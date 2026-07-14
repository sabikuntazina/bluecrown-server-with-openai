const { jwtVerify, SignJWT } = require('jose-cjs');
require('dotenv').config();

const JWT_SECRET = process.env.JWT_SECRET || 'bluecrown_super_secret_jwt_key_that_is_long_enough_to_be_secure';
const secretKey = new TextEncoder().encode(JWT_SECRET);

// Function to generate JWT Token
async function generateToken(payload) {
  return await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secretKey);
}

// Middleware to verify JWT Token
async function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ message: 'Access denied. No token provided.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const { payload } = await jwtVerify(token, secretKey);
    req.user = payload; // Contains email, role, id, name
    next();
  } catch (error) {
    console.error('JWT verification error:', error.message);
    return res.status(403).json({ message: 'Invalid or expired token.' });
  }
}

// Middleware to verify specific roles
function verifyRole(allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Unauthorized. User not authenticated.' });
    }
    const role = req.user.role ? req.user.role.toLowerCase() : '';
    const rolesToCheck = allowedRoles.map(r => r.toLowerCase());
    
    if (!rolesToCheck.includes(role)) {
      return res.status(403).json({ message: 'Forbidden. Insufficient permissions.' });
    }
    next();
  };
}

const verifySupporter = verifyRole(['supporter']);
const verifyCreator = verifyRole(['creator']);
const verifyAdmin = verifyRole(['admin']);

module.exports = {
  generateToken,
  verifyToken,
  verifySupporter,
  verifyCreator,
  verifyAdmin,
  verifyRole
};
