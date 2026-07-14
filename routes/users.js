const express = require('express');
const router = express.Router();
const { collections } = require('../db');
const { verifyToken, verifyAdmin } = require('../middleware/auth');
const { ObjectId } = require('mongodb');

// GET ALL USERS (Admin only)
router.get('/', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const usersColl = collections.users();
    const users = await usersColl.find({}, { projection: { password: 0 } }).toArray();
    res.json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Server error fetching users.' });
  }
});

// UPDATE USER ROLE (Admin only)
router.put('/:id/role', verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;
  const { role } = req.body;

  const validRoles = ['supporter', 'creator', 'admin'];
  if (!role || !validRoles.includes(role.toLowerCase())) {
    return res.status(400).json({ message: 'Invalid role selected.' });
  }

  try {
    const usersColl = collections.users();
    const result = await usersColl.updateOne(
      { _id: new ObjectId(id) },
      { $set: { role: role.toLowerCase() } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }

    res.json({ message: `User role updated to ${role} successfully.` });
  } catch (error) {
    console.error('Error updating user role:', error);
    res.status(500).json({ message: 'Server error updating role.' });
  }
});

// DELETE USER (Admin only)
router.delete('/:id', verifyToken, verifyAdmin, async (req, res) => {
  const { id } = req.params;

  try {
    const usersColl = collections.users();
    const user = await usersColl.findOne({ _id: new ObjectId(id) });
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    // Delete user
    await usersColl.deleteOne({ _id: new ObjectId(id) });

    res.json({ message: 'User removed from database successfully.' });
  } catch (error) {
    console.error('Error deleting user:', error);
    res.status(500).json({ message: 'Server error removing user.' });
  }
});

// GET ADMIN STATS (Admin only)
router.get('/stats', verifyToken, verifyAdmin, async (req, res) => {
  try {
    const usersColl = collections.users();
    const paymentsColl = collections.payments();

    const totalSupporters = await usersColl.countDocuments({ role: 'supporter' });
    const totalCreators = await usersColl.countDocuments({ role: 'creator' });

    // Sum of all user credits
    const creditStats = await usersColl.aggregate([
      { $group: { _id: null, totalCredits: { $sum: '$credits' } } }
    ]).toArray();
    const totalCredits = creditStats[0]?.totalCredits || 0;

    // Payments stats (total amount processed and counts)
    const paymentStats = await paymentsColl.aggregate([
      { $group: { _id: null, totalAmount: { $sum: '$amount' }, count: { $sum: 1 } } }
    ]).toArray();
    const totalPaymentsAmount = paymentStats[0]?.totalAmount || 0;
    const totalPaymentsCount = paymentStats[0]?.count || 0;

    // Get recent payments for chart
    const recentPayments = await paymentsColl.find()
      .sort({ date: 1 })
      .limit(30)
      .toArray();

    res.json({
      totalSupporters,
      totalCreators,
      totalCredits,
      totalPaymentsAmount,
      totalPaymentsCount,
      recentPayments
    });
  } catch (error) {
    console.error('Error fetching admin stats:', error);
    res.status(500).json({ message: 'Server error fetching stats.' });
  }
});

module.exports = router;
