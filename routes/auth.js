const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { collections } = require('../db');
const { generateToken, verifyToken } = require('../middleware/auth');

// REGISTER USER
router.post('/register', async (req, res) => {
  const { name, email, photoUrl, password, role } = req.body;

  // Basic validation
  if (!name || !email || !password || !role) {
    return res.status(400).json({ message: 'All fields are required.' });
  }

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return res.status(400).json({ message: 'Invalid email format.' });
  }

  // Validate password strength (at least 6 characters)
  if (password.length < 6) {
    return res.status(400).json({ message: 'Password must be at least 6 characters long.' });
  }

  try {
    const usersColl = collections.users();
    
    // Check if email already exists
    const existingUser = await usersColl.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({ message: 'Email already exists.' });
    }

    // Determine initial credits
    let credits = 0;
    const lowerRole = role.toLowerCase();
    if (lowerRole === 'supporter') {
      credits = 50;
    } else if (lowerRole === 'creator') {
      credits = 20;
    } else if (lowerRole === 'admin') {
      credits = 0; // Admin gets 0 by default
    } else {
      return res.status(400).json({ message: 'Invalid role selected.' });
    }

    // Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const newUser = {
      name,
      email: email.toLowerCase(),
      photoUrl: photoUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
      password: hashedPassword,
      role: lowerRole,
      credits,
      createdAt: new Date()
    };

    const result = await usersColl.insertOne(newUser);
    
    // Generate JWT Token
    const token = await generateToken({
      id: result.insertedId.toString(),
      name: newUser.name,
      email: newUser.email,
      role: newUser.role
    });

    res.status(201).json({
      message: 'Registration successful!',
      token,
      user: {
        id: result.insertedId.toString(),
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        photoUrl: newUser.photoUrl,
        credits: newUser.credits
      }
    });

  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({ message: 'Server error during registration.' });
  }
});

// LOGIN USER
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ message: 'Email and password are required.' });
  }

  try {
    const usersColl = collections.users();
    const user = await usersColl.findOne({ email: email.toLowerCase() });

    if (!user) {
      return res.status(400).json({ message: 'Invalid email or password.' });
    }

    // Verify password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid email or password.' });
    }

    // Generate token
    const token = await generateToken({
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role
    });

    res.json({
      message: 'Login successful!',
      token,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        photoUrl: user.photoUrl,
        credits: user.credits
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error during login.' });
  }
});

// GOOGLE SIGN-IN
router.post('/google-signin', async (req, res) => {
  const { name, email, photoUrl } = req.body;

  if (!email) {
    return res.status(400).json({ message: 'Google email is required.' });
  }

  try {
    const usersColl = collections.users();
    let user = await usersColl.findOne({ email: email.toLowerCase() });

    if (!user) {
      // User doesn't exist, create a new Supporter account with 50 credits
      const mockPassword = await bcrypt.hash(Math.random().toString(36).slice(-8), 10);
      const newUser = {
        name: name || 'Google User',
        email: email.toLowerCase(),
        photoUrl: photoUrl || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
        password: mockPassword,
        role: 'supporter', // Google logins are Supporters by default
        credits: 50,
        createdAt: new Date()
      };

      const result = await usersColl.insertOne(newUser);
      user = { ...newUser, _id: result.insertedId };
    }

    // Generate token
    const token = await generateToken({
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role
    });

    res.json({
      message: 'Google Sign-in successful!',
      token,
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        photoUrl: user.photoUrl,
        credits: user.credits
      }
    });
  } catch (error) {
    console.error('Google sign-in error:', error);
    res.status(500).json({ message: 'Server error during Google sign-in.' });
  }
});

// GET CURRENT USER PROFILE
router.get('/profile', verifyToken, async (req, res) => {
  try {
    const usersColl = collections.users();
    const user = await usersColl.findOne({ email: req.user.email });

    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    res.json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        photoUrl: user.photoUrl,
        credits: user.credits
      }
    });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ message: 'Server error fetching profile.' });
  }
});

module.exports = router;
