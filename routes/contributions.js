const express = require('express');
const router = express.Router();
const { collections } = require('../db');
const { verifyToken, verifySupporter, verifyCreator } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');
const { ObjectId } = require('mongodb');

// SUBMIT A CONTRIBUTION (Supporter only)
router.post('/', verifyToken, verifySupporter, async (req, res) => {
  const { campaignId, contributionAmount, message } = req.body;

  if (!campaignId || !contributionAmount) {
    return res.status(400).json({ message: 'Campaign ID and Contribution amount are required.' });
  }

  const amount = Number(contributionAmount);
  if (isNaN(amount) || amount <= 0) {
    return res.status(400).json({ message: 'Contribution amount must be a positive number.' });
  }

  try {
    const campaignsColl = collections.campaigns();
    const usersColl = collections.users();
    const contributionsColl = collections.contributions();

    // 1. Find Campaign
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(campaignId) });
    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }

    if (campaign.status !== 'approved' || campaign.isSuspended) {
      return res.status(400).json({ message: 'Campaign is not accepting contributions.' });
    }

    if (new Date(campaign.deadline) < new Date()) {
      return res.status(400).json({ message: 'Campaign deadline has passed.' });
    }

    if (amount < campaign.minimumContribution) {
      return res.status(400).json({
        message: `Contribution must be at least the minimum of ${campaign.minimumContribution} credits.`
      });
    }

    // 2. Find Supporter & check credits
    const supporter = await usersColl.findOne({ email: req.user.email.toLowerCase() });
    if (!supporter) {
      return res.status(404).json({ message: 'Supporter account not found.' });
    }

    if (supporter.credits < amount) {
      return res.status(400).json({ message: 'Insufficient available credits. Please purchase more.' });
    }

    // 3. Deduct credits from supporter immediately
    await usersColl.updateOne(
      { email: req.user.email.toLowerCase() },
      { $inc: { credits: -amount } }
    );

    // 4. Save Contribution as pending
    const newContribution = {
      campaignId,
      campaignTitle: campaign.title,
      contributionAmount: amount,
      supporterEmail: supporter.email,
      supporterName: supporter.name,
      creatorName: campaign.creatorName,
      creatorEmail: campaign.creatorEmail,
      date: new Date(),
      status: 'pending',
      message: message || ''
    };

    await contributionsColl.insertOne(newContribution);

    // 5. Notify Creator
    await createNotification(
      `New contribution of ${amount} credits to "${campaign.title}" by ${supporter.name} is pending.`,
      campaign.creatorEmail,
      '/dashboard'
    );

    res.status(201).json({ message: 'Contribution submitted successfully and credits reserved!' });

  } catch (error) {
    console.error('Contribution error:', error);
    res.status(500).json({ message: 'Server error processing contribution.' });
  }
});

// GET SUPPORTER CONTRIBUTIONS WITH PAGINATION
router.get('/supporter', verifyToken, verifySupporter, async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 5;
  const skip = (page - 1) * limit;

  try {
    const contributionsColl = collections.contributions();
    const query = { supporterEmail: req.user.email.toLowerCase() };

    const totalContributions = await contributionsColl.countDocuments(query);
    const contributions = await contributionsColl
      .find(query)
      .sort({ date: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    const totalPages = Math.ceil(totalContributions / limit);

    res.json({
      contributions,
      totalPages,
      currentPage: page,
      totalContributions
    });
  } catch (error) {
    console.error('Error fetching supporter contributions:', error);
    res.status(500).json({ message: 'Server error fetching contributions.' });
  }
});

// GET SUPPORTER APPROVED CONTRIBUTIONS (for stats cards)
router.get('/supporter/approved', verifyToken, verifySupporter, async (req, res) => {
  try {
    const contributionsColl = collections.contributions();
    const list = await contributionsColl.find({
      supporterEmail: req.user.email.toLowerCase(),
      status: 'approved'
    }).toArray();
    res.json(list);
  } catch (error) {
    console.error('Error fetching approved contributions:', error);
    res.status(500).json({ message: 'Server error fetching approved contributions.' });
  }
});

// GET CREATOR PENDING CONTRIBUTIONS (to review)
router.get('/creator/pending', verifyToken, verifyCreator, async (req, res) => {
  try {
    const contributionsColl = collections.contributions();
    const pendingContributions = await contributionsColl
      .find({
        creatorEmail: req.user.email.toLowerCase(),
        status: 'pending'
      })
      .toArray();
    res.json(pendingContributions);
  } catch (error) {
    console.error('Error fetching creator pending contributions:', error);
    res.status(500).json({ message: 'Server error fetching contributions.' });
  }
});

// CREATOR APPROVE CONTRIBUTION
router.put('/:id/approve', verifyToken, verifyCreator, async (req, res) => {
  const { id } = req.params;
  try {
    const contributionsColl = collections.contributions();
    const campaignsColl = collections.campaigns();
    const usersColl = collections.users();

    // Find contribution
    const contribution = await contributionsColl.findOne({ _id: new ObjectId(id) });
    if (!contribution) {
      return res.status(404).json({ message: 'Contribution not found.' });
    }

    if (contribution.creatorEmail !== req.user.email.toLowerCase()) {
      return res.status(403).json({ message: 'Not authorized to approve this contribution.' });
    }

    if (contribution.status !== 'pending') {
      return res.status(400).json({ message: 'Contribution is already processed.' });
    }

    // 1. Approve contribution
    await contributionsColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: 'approved' } }
    );

    // 2. Add to campaign raisedAmount
    await campaignsColl.updateOne(
      { _id: new ObjectId(contribution.campaignId) },
      { $inc: { raisedAmount: Number(contribution.contributionAmount) } }
    );

    // 3. Add to creator's credits (raised earnings)
    await usersColl.updateOne(
      { email: req.user.email.toLowerCase() },
      { $inc: { credits: Number(contribution.contributionAmount) } }
    );

    // 4. Notify supporter
    await createNotification(
      `Your Contribution of ${contribution.contributionAmount} credits to ${contribution.campaignTitle} was approved by ${contribution.creatorName}`,
      contribution.supporterEmail,
      '/dashboard/supporter-home'
    );

    res.json({ message: 'Contribution approved successfully!' });

  } catch (error) {
    console.error('Error approving contribution:', error);
    res.status(500).json({ message: 'Server error approving contribution.' });
  }
});

// CREATOR REJECT CONTRIBUTION (refund supporter)
router.put('/:id/reject', verifyToken, verifyCreator, async (req, res) => {
  const { id } = req.params;
  try {
    const contributionsColl = collections.contributions();
    const usersColl = collections.users();

    // Find contribution
    const contribution = await contributionsColl.findOne({ _id: new ObjectId(id) });
    if (!contribution) {
      return res.status(404).json({ message: 'Contribution not found.' });
    }

    if (contribution.creatorEmail !== req.user.email.toLowerCase()) {
      return res.status(403).json({ message: 'Not authorized to reject this contribution.' });
    }

    if (contribution.status !== 'pending') {
      return res.status(400).json({ message: 'Contribution is already processed.' });
    }

    // 1. Reject contribution
    await contributionsColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: 'rejected' } }
    );

    // 2. Refund supporter credits
    await usersColl.updateOne(
      { email: contribution.supporterEmail },
      { $inc: { credits: Number(contribution.contributionAmount) } }
    );

    // 3. Notify supporter
    await createNotification(
      `Your Contribution of ${contribution.contributionAmount} credits to ${contribution.campaignTitle} was rejected by ${contribution.creatorName}`,
      contribution.supporterEmail,
      '/dashboard/supporter-home'
    );

    res.json({ message: 'Contribution rejected and credits refunded.' });

  } catch (error) {
    console.error('Error rejecting contribution:', error);
    res.status(500).json({ message: 'Server error rejecting contribution.' });
  }
});

module.exports = router;
