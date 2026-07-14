const express = require('express');
const router = express.Router();
const { collections } = require('../db');
const { verifyToken, verifyCreator, verifyAdmin } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');
const { ObjectId } = require('mongodb');

// SUBMIT WITHDRAWAL REQUEST (Creator only)
router.post('/', verifyToken, verifyCreator, async (req, res) => {
  const { withdrawalCredit, paymentSystem, accountNumber } = req.body;

  if (!withdrawalCredit || !paymentSystem || !accountNumber) {
    return res.status(400).json({ message: 'All withdrawal fields are required.' });
  }

  const credits = Number(withdrawalCredit);
  if (isNaN(credits) || credits <= 0) {
    return res.status(400).json({ message: 'Credits must be a positive number.' });
  }

  if (credits < 200) {
    return res.status(400).json({ message: 'Minimum withdrawal amount is 200 credits ($10).' });
  }

  try {
    const usersColl = collections.users();
    const creator = await usersColl.findOne({ email: req.user.email.toLowerCase() });

    if (!creator) {
      return res.status(404).json({ message: 'Creator profile not found.' });
    }

    if (creator.credits < credits) {
      return res.status(400).json({ message: 'Insufficient credits to withdraw this amount.' });
    }

    const dollars = credits / 20;

    const newWithdrawal = {
      creatorEmail: creator.email,
      creatorName: creator.name,
      withdrawalCredit: credits,
      withdrawalAmount: dollars, // in USD
      paymentSystem,
      accountNumber,
      withdrawDate: new Date(),
      status: 'pending'
    };

    await collections.withdrawals().insertOne(newWithdrawal);

    // Notify Admin of the withdrawal request
    // Admin notification is not strictly requested but it is a great user experience
    res.status(201).json({ message: 'Withdrawal request submitted successfully.' });

  } catch (error) {
    console.error('Withdrawal request error:', error);
    res.status(500).json({ message: 'Server error requesting withdrawal.' });
  }
});

// GET CREATOR WITHDRAWAL HISTORY
router.get('/creator', verifyToken, verifyCreator, async (req, res) => {
  try {
    const list = await collections.withdrawals()
      .find({ creatorEmail: req.user.email.toLowerCase() })
      .sort({ withdrawDate: -1 })
      .toArray();
    res.json(list);
  } catch (error) {
    console.error('Error fetching creator withdrawals:', error);
    res.status(500).json({ message: 'Server error fetching withdrawal history.' });
  }
});

// GET PENDING WITHDRAWALS FOR ADMIN
router.get('/admin/pending', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const list = await collections.withdrawals()
      .find({ status: 'pending' })
      .sort({ withdrawDate: -1 })
      .toArray();
    res.json(list);
  } catch (error) {
    console.error('Error fetching admin withdrawals:', error);
    res.status(500).json({ message: 'Server error fetching pending withdrawals.' });
  }
});

// ADMIN APPROVE WITHDRAWAL (Payment Success)
router.put('/:id/approve', verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const withdrawalsColl = collections.withdrawals();
    const usersColl = collections.users();

    const request = await withdrawalsColl.findOne({ _id: new ObjectId(id) });
    if (!request) {
      return res.status(404).json({ message: 'Withdrawal request not found.' });
    }

    if (request.status !== 'pending') {
      return res.status(400).json({ message: 'Withdrawal request already processed.' });
    }

    // Verify creator still has enough credits
    const creator = await usersColl.findOne({ email: request.creatorEmail });
    if (!creator || creator.credits < request.withdrawalCredit) {
      // Revert/Reject or show error
      return res.status(400).json({ message: 'Creator has insufficient credits to complete this withdrawal.' });
    }

    // 1. Update withdrawal status
    await withdrawalsColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: 'approved' } }
    );

    // 2. Decrease Creator's raised credits
    await usersColl.updateOne(
      { email: request.creatorEmail },
      { $inc: { credits: -Number(request.withdrawalCredit) } }
    );

    // 3. Notify Creator
    await createNotification(
      `Your withdrawal request of $${request.withdrawalAmount} (${request.withdrawalCredit} credits) was processed successfully.`,
      request.creatorEmail,
      '/dashboard/payment-history'
    );

    res.json({ message: 'Withdrawal approved and credits deducted successfully!' });

  } catch (error) {
    console.error('Error approving withdrawal:', error);
    res.status(500).json({ message: 'Server error approving withdrawal.' });
  }
});

module.exports = router;
