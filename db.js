const { MongoClient } = require('mongodb');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const uri = process.env.MONGODB_URI;
if (!uri) {
  console.error("MONGODB_URI is not defined in environment variables!");
  process.exit(1);
}

const client = new MongoClient(uri);

let db = null;

async function connectDB() {
  if (db) return db;
  try {
    await client.connect();
    // The db name is extracted from the URI or defaults to 'bluecrown'
    db = client.db('bluecrown');
    console.log('Successfully connected to MongoDB Atlas (BlueCrown DB)');
    
    // Create indexes for optimization
    await db.collection('users').createIndex({ email: 1 }, { unique: true });
    await db.collection('campaigns').createIndex({ creatorEmail: 1 });
    await db.collection('contributions').createIndex({ supporterEmail: 1 });
    await db.collection('contributions').createIndex({ campaignId: 1 });
    await db.collection('notifications').createIndex({ toEmail: 1, time: -1 });
    
    // Seed default admin user if it doesn't exist
    const usersColl = db.collection('users');
    const adminUser = await usersColl.findOne({ email: 'admin@bluecrown.com' });
    if (!adminUser) {
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash('admin123', salt);
      await usersColl.insertOne({
        name: 'Platform Admin',
        email: 'admin@bluecrown.com',
        photoUrl: 'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=150&q=80',
        password: hashedPassword,
        role: 'admin',
        credits: 0,
        createdAt: new Date()
      });
      console.log('Seeded default admin user (admin@bluecrown.com / admin123)');
    }
    
    return db;
  } catch (err) {
    console.error('Failed to connect to MongoDB Atlas:', err);
    throw err;
  }
}

function getDb() {
  if (!db) {
    throw new Error('Database not initialized. Call connectDB first.');
  }
  return db;
}

// Helpers to get collections
const collections = {
  users: () => getDb().collection('users'),
  campaigns: () => getDb().collection('campaigns'),
  contributions: () => getDb().collection('contributions'),
  withdrawals: () => getDb().collection('withdrawals'),
  payments: () => getDb().collection('payments'),
  notifications: () => getDb().collection('notifications'),
  reports: () => getDb().collection('reports')
};

module.exports = {
  connectDB,
  getDb,
  collections
};
