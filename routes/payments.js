const express = require('express');
const router = express.Router();
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { collections } = require('../db');
const { verifyToken, verifySupporter } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');

const packages = {
  100: 10,   // 100 credits = $10
  300: 25,   // 300 credits = $25
  800: 60,   // 800 credits = $60
  1500: 110  // 1500 credits = $110
};

// 1. CREATE STRIPE CHECKOUT SESSION (Redirects to Stripe Page)
router.post('/create-checkout-session', verifyToken, verifySupporter, async (req, res) => {
  const { credits } = req.body;

  if (!credits || !packages[credits]) {
    return res.status(400).json({ message: 'Invalid credit package selected.' });
  }

  const price = packages[credits];

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'usd',
            product_data: {
              name: `${credits} BlueCrown Credits`,
              description: `Pledging to buy ${credits} credits on the BlueCrown platform`,
            },
            unit_amount: price * 100, // Stripe expects amount in cents
          },
          quantity: 1,
        },
      ],
      mode: 'payment',
      // Dynamic success URL passing session details back to client
      success_url: `http://localhost:3000/dashboard/purchase-credit?session_id={CHECKOUT_SESSION_ID}&success=true&credits=${credits}&amount=${price}`,
      cancel_url: `http://localhost:3000/dashboard/purchase-credit?cancelled=true`,
      metadata: {
        supporterEmail: req.user.email.toLowerCase(),
        supporterName: req.user.name,
        credits: credits.toString(),
        amount: price.toString()
      }
    });

    res.json({ url: session.url });
  } catch (error) {
    console.error('Error creating Stripe checkout session:', error);
    res.status(500).json({ message: 'Stripe Checkout Session creation failed.' });
  }
});

// 2. CONFIRM STRIPE CHECKOUT SESSION AND ADD CREDITS
router.post('/confirm-checkout-session', verifyToken, verifySupporter, async (req, res) => {
  const { sessionId } = req.body;

  if (!sessionId) {
    return res.status(400).json({ message: 'Session ID is required.' });
  }

  try {
    const paymentsColl = collections.payments();
    
    // Check if this session was already processed/credited
    const existingPayment = await paymentsColl.findOne({ paymentIntentId: sessionId });
    if (existingPayment) {
      return res.status(400).json({ message: 'This checkout session was already processed.' });
    }

    // Retrieve session from Stripe
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    
    if (session.payment_status !== 'paid') {
      return res.status(400).json({ message: 'Checkout session is not paid yet.' });
    }

    const supporterEmail = session.metadata.supporterEmail;
    const creditCount = Number(session.metadata.credits);
    const cost = Number(session.metadata.amount);

    const usersColl = collections.users();

    // Credit supporter's account
    await usersColl.updateOne(
      { email: supporterEmail },
      { $inc: { credits: creditCount } }
    );

    // Save payment record
    const newPayment = {
      supporterEmail,
      supporterName: session.metadata.supporterName || req.user.name,
      amount: cost,
      credits: creditCount,
      paymentIntentId: sessionId, // Store session ID to prevent double credits
      date: new Date(),
      status: 'succeeded'
    };

    await paymentsColl.insertOne(newPayment);

    // Send notification
    await createNotification(
      `You successfully purchased ${creditCount} credits for $${cost} via Stripe.`,
      supporterEmail,
      '/dashboard/supporter-home'
    );

    res.json({
      message: 'Stripe payment successfully verified! Credits added.',
      creditsAdded: creditCount
    });

  } catch (error) {
    console.error('Error confirming checkout session:', error);
    res.status(500).json({ message: 'Error verifying Stripe checkout session.' });
  }
});

// 3. GET SUPPORTER PAYMENT HISTORY
router.get('/supporter-history', verifyToken, verifySupporter, async (req, res) => {
  try {
    const list = await collections.payments()
      .find({ supporterEmail: req.user.email.toLowerCase() })
      .sort({ date: -1 })
      .toArray();
    res.json(list);
  } catch (error) {
    console.error('Error fetching supporter payment history:', error);
    res.status(500).json({ message: 'Server error fetching payment history.' });
  }
});

// Legacy elements endpoint (fallback)
router.post('/create-payment-intent', verifyToken, verifySupporter, async (req, res) => {
  const { credits } = req.body;
  if (!credits || !packages[credits]) return res.status(400).json({ message: 'Invalid package.' });
  const price = packages[credits];
  try {
    const paymentIntent = await stripe.paymentIntents.create({
      amount: price * 100,
      currency: 'usd',
      metadata: { supporterEmail: req.user.email.toLowerCase(), credits: credits.toString() }
    });
    res.json({ clientSecret: paymentIntent.client_secret, amount: price, credits });
  } catch (err) {
    res.status(500).json({ message: 'Failed to create intent.' });
  }
});

router.post('/confirm-payment', verifyToken, verifySupporter, async (req, res) => {
  const { paymentIntentId, credits, amount } = req.body;
  try {
    const usersColl = collections.users();
    const paymentsColl = collections.payments();
    await usersColl.updateOne({ email: req.user.email.toLowerCase() }, { $inc: { credits: Number(credits) } });
    await paymentsColl.insertOne({
      supporterEmail: req.user.email.toLowerCase(),
      supporterName: req.user.name,
      amount: Number(amount),
      credits: Number(credits),
      paymentIntentId,
      date: new Date(),
      status: 'succeeded'
    });
    res.json({ message: 'Credits added successfully.' });
  } catch (err) {
    res.status(500).json({ message: 'Confirm failed.' });
  }
});

module.exports = router;
