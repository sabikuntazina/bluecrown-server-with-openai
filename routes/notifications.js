const express = require('express');
const router = express.Router();
const { collections } = require('../db');
const { verifyToken } = require('../middleware/auth');
const { ObjectId } = require('mongodb');

// GET USER NOTIFICATIONS
router.get('/', verifyToken, async (req, res) => {
  try {
    const notificationsColl = collections.notifications();
    const list = await notificationsColl
      .find({ toEmail: req.user.email.toLowerCase() })
      .sort({ time: -1 })
      .toArray();
    res.json(list);
  } catch (error) {
    console.error('Error fetching notifications:', error);
    res.status(500).json({ message: 'Server error fetching notifications.' });
  }
});

// MARK ALL AS READ (optional but helpful)
router.put('/mark-read', verifyToken, async (req, res) => {
  try {
    const notificationsColl = collections.notifications();
    await notificationsColl.updateMany(
      { toEmail: req.user.email.toLowerCase(), isRead: false },
      { $set: { isRead: true } }
    );
    res.json({ message: 'Notifications marked as read.' });
  } catch (error) {
    console.error('Error marking notifications read:', error);
    res.status(500).json({ message: 'Server error updating notifications.' });
  }
});

module.exports = router;
