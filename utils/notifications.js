const { collections } = require('../db');

/**
 * Creates and saves a notification in the database
 * @param {string} message - Notification message content
 * @param {string} toEmail - Email address of recipient
 * @param {string} actionRoute - Dashboard navigation route
 */
async function createNotification(message, toEmail, actionRoute) {
  try {
    const notification = {
      message,
      toEmail: toEmail.toLowerCase(),
      actionRoute,
      time: new Date(),
      isRead: false
    };
    await collections.notifications().insertOne(notification);
    console.log(`Notification sent to ${toEmail}: "${message}"`);
  } catch (error) {
    console.error('Error creating notification:', error);
  }
}

module.exports = {
  createNotification
};
