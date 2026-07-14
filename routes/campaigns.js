const express = require('express');
const router = express.Router();
const { collections } = require('../db');
const { verifyToken, verifyCreator, verifyAdmin, verifySupporter } = require('../middleware/auth');
const { createNotification } = require('../utils/notifications');
const { ObjectId } = require('mongodb');

// CREATE CAMPAIGN
router.post('/', verifyToken, verifyCreator, async (req, res) => {
  const { title, story, category, fundingGoal, minimumContribution, deadline, rewardInfo, imageUrl } = req.body;

  if (!title || !story || !category || !fundingGoal || !minimumContribution || !deadline || !rewardInfo || !imageUrl) {
    return res.status(400).json({ message: 'All campaign fields are required.' });
  }

  try {
    const campaignsColl = collections.campaigns();
    const newCampaign = {
      title,
      story,
      category,
      fundingGoal: Number(fundingGoal),
      minimumContribution: Number(minimumContribution),
      deadline: new Date(deadline),
      rewardInfo,
      imageUrl,
      creatorEmail: req.user.email.toLowerCase(),
      creatorName: req.user.name,
      raisedAmount: 0,
      status: 'pending', // Requires admin approval
      reportsCount: 0,
      isSuspended: false,
      createdAt: new Date()
    };

    const result = await campaignsColl.insertOne(newCampaign);
    res.status(201).json({
      message: 'Campaign submitted for approval!',
      campaignId: result.insertedId.toString()
    });
  } catch (error) {
    console.error('Error creating campaign:', error);
    res.status(500).json({ message: 'Server error creating campaign.' });
  }
});

// GET ACTIVE CAMPAIGNS (for Supporters - approved and not expired, not suspended)
router.get('/active', async (req, res) => {
  try {
    const campaignsColl = collections.campaigns();
    const now = new Date();
    
    const activeCampaigns = await campaignsColl.find({
      status: 'approved',
      deadline: { $gt: now },
      isSuspended: { $ne: true }
    }).toArray();

    res.json(activeCampaigns);
  } catch (error) {
    console.error('Error fetching active campaigns:', error);
    res.status(500).json({ message: 'Server error fetching active campaigns.' });
  }
});

// GET ALL CAMPAIGNS FOR ADMIN
router.get('/admin/all', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const campaignsColl = collections.campaigns();
    const allCampaigns = await campaignsColl.find().sort({ createdAt: -1 }).toArray();
    res.json(allCampaigns);
  } catch (error) {
    console.error('Error fetching admin campaigns:', error);
    res.status(500).json({ message: 'Server error fetching all campaigns.' });
  }
});

// GET PENDING CAMPAIGNS FOR ADMIN
router.get('/admin/pending', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const campaignsColl = collections.campaigns();
    const pendingCampaigns = await campaignsColl.find({ status: 'pending' }).toArray();
    res.json(pendingCampaigns);
  } catch (error) {
    console.error('Error fetching pending campaigns:', error);
    res.status(500).json({ message: 'Server error fetching pending campaigns.' });
  }
});

// GET CREATOR CAMPAIGNS (sorted by deadline descending)
router.get('/creator', verifyToken, verifyCreator, async (req, res) => {
  try {
    const campaignsColl = collections.campaigns();
    const creatorCampaigns = await campaignsColl
      .find({ creatorEmail: req.user.email.toLowerCase() })
      .sort({ deadline: -1 })
      .toArray();
    res.json(creatorCampaigns);
  } catch (error) {
    console.error('Error fetching creator campaigns:', error);
    res.status(500).json({ message: 'Server error fetching creator campaigns.' });
  }
});

// GET ALL REPORTS (Admin only)
router.get('/admin/reports/all', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const reportsColl = collections.reports();
    const reports = await reportsColl.find().sort({ date: -1 }).toArray();
    res.json(reports);
  } catch (error) {
    console.error('Error fetching reports:', error);
    res.status(500).json({ message: 'Server error fetching reports.' });
  }
});

// GET CAMPAIGN BY ID
router.get('/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const campaignsColl = collections.campaigns();
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(id) });
    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }
    res.json(campaign);
  } catch (error) {
    console.error('Error fetching campaign:', error);
    res.status(500).json({ message: 'Server error fetching campaign.' });
  }
});

// UPDATE CAMPAIGN (creator only, title, story, rewardInfo)
router.put('/:id', verifyToken, verifyCreator, async (req, res) => {
  const { id } = req.params;
  const { title, story, rewardInfo } = req.body;

  if (!title || !story || !rewardInfo) {
    return res.status(400).json({ message: 'Title, story, and rewards are required.' });
  }

  try {
    const campaignsColl = collections.campaigns();
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(id) });

    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }

    if (campaign.creatorEmail !== req.user.email.toLowerCase()) {
      return res.status(403).json({ message: 'Not authorized to edit this campaign.' });
    }

    await campaignsColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { title, story, rewardInfo } }
    );

    res.json({ message: 'Campaign updated successfully!' });
  } catch (error) {
    console.error('Error updating campaign:', error);
    res.status(500).json({ message: 'Server error updating campaign.' });
  }
});

// ADMIN APPROVE CAMPAIGN
router.put('/:id/approve', verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const campaignsColl = collections.campaigns();
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(id) });

    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }

    await campaignsColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: 'approved' } }
    );

    // Notify creator
    await createNotification(
      `Your campaign "${campaign.title}" was approved by Admin.`,
      campaign.creatorEmail,
      '/dashboard'
    );

    res.json({ message: 'Campaign approved successfully!' });
  } catch (error) {
    console.error('Error approving campaign:', error);
    res.status(500).json({ message: 'Server error approving campaign.' });
  }
});

// ADMIN REJECT CAMPAIGN
router.put('/:id/reject', verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const campaignsColl = collections.campaigns();
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(id) });

    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }

    await campaignsColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { status: 'rejected' } }
    );

    // Notify creator
    await createNotification(
      `Your campaign "${campaign.title}" was rejected by Admin.`,
      campaign.creatorEmail,
      '/dashboard'
    );

    res.json({ message: 'Campaign rejected.' });
  } catch (error) {
    console.error('Error rejecting campaign:', error);
    res.status(500).json({ message: 'Server error rejecting campaign.' });
  }
});

// DELETE CAMPAIGN (Creator: deletes & refunds all approved supporters, Admin: deletes)
router.delete('/:id', verifyToken, async (req, res) => {
  const { id } = req.params;
  const userEmail = req.user.email.toLowerCase();
  const isAdmin = req.user.role === 'admin';

  try {
    const campaignsColl = collections.campaigns();
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(id) });

    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }

    if (!isAdmin && campaign.creatorEmail !== userEmail) {
      return res.status(403).json({ message: 'Not authorized to delete this campaign.' });
    }

    const contributionsColl = collections.contributions();
    const usersColl = collections.users();

    // Refund Logic: Find all approved contributions for this campaign
    const approvedContributions = await contributionsColl.find({
      campaignId: id,
      status: 'approved'
    }).toArray();

    // Loop through each and refund credits to supporters
    for (const contribution of approvedContributions) {
      // Refund credits
      await usersColl.updateOne(
        { email: contribution.supporterEmail },
        { $inc: { credits: Number(contribution.contributionAmount) } }
      );

      // Notify the supporter
      await createNotification(
        `Your contribution of ${contribution.contributionAmount} credits to "${campaign.title}" was refunded because the creator deleted the campaign.`,
        contribution.supporterEmail,
        '/dashboard/supporter-home'
      );
    }

    // Also handle pending contributions (refund credits since they were deducted at submission time)
    const pendingContributions = await contributionsColl.find({
      campaignId: id,
      status: 'pending'
    }).toArray();

    for (const contribution of pendingContributions) {
      await usersColl.updateOne(
        { email: contribution.supporterEmail },
        { $inc: { credits: Number(contribution.contributionAmount) } }
      );
    }

    // Delete all contributions associated with the campaign
    await contributionsColl.deleteMany({ campaignId: id });

    // Delete any reports associated with the campaign
    await collections.reports().deleteMany({ campaignId: id });

    // Delete the campaign
    await campaignsColl.deleteOne({ _id: new ObjectId(id) });

    res.json({ message: 'Campaign deleted and supporters refunded successfully.' });
  } catch (error) {
    console.error('Error deleting campaign:', error);
    res.status(500).json({ message: 'Server error deleting campaign.' });
  }
});

// REPORT CAMPAIGN (Supporter only)
router.post('/:id/report', verifyToken, verifySupporter, async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  if (!reason) {
    return res.status(400).json({ message: 'Reason for reporting is required.' });
  }

  try {
    const campaignsColl = collections.campaigns();
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(id) });

    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }

    // Insert report record
    const reportsColl = collections.reports();
    await reportsColl.insertOne({
      campaignId: id,
      campaignTitle: campaign.title,
      reporterName: req.user.name,
      reporterEmail: req.user.email.toLowerCase(),
      reason,
      date: new Date()
    });

    // Increment reportsCount in campaign
    await campaignsColl.updateOne(
      { _id: new ObjectId(id) },
      { $inc: { reportsCount: 1 } }
    );

    res.json({ message: 'Campaign reported successfully.' });
  } catch (error) {
    console.error('Error reporting campaign:', error);
    res.status(500).json({ message: 'Server error reporting campaign.' });
  }
});


// ADMIN SUSPEND CAMPAIGN
router.put('/:id/suspend', verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;
  try {
    const campaignsColl = collections.campaigns();
    const campaign = await campaignsColl.findOne({ _id: new ObjectId(id) });

    if (!campaign) {
      return res.status(404).json({ message: 'Campaign not found.' });
    }

    const currentSuspensionState = campaign.isSuspended || false;
    await campaignsColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { isSuspended: !currentSuspensionState } }
    );

    // Notify creator
    await createNotification(
      `Your campaign "${campaign.title}" has been ${!currentSuspensionState ? 'suspended' : 'unsuspended'} by Admin.`,
      campaign.creatorEmail,
      '/dashboard'
    );

    res.json({ message: `Campaign successfully ${!currentSuspensionState ? 'suspended' : 'unsuspended'}.` });
  } catch (error) {
    console.error('Error suspending campaign:', error);
    res.status(500).json({ message: 'Server error changing campaign suspension status.' });
  }
});

module.exports = router;
