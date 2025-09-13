const jwt = require('jsonwebtoken');
const { getDb } = require('../models/database');

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
};

const checkClubMembership = (req, res, next) => {
  const db = getDb();
  const clubId = req.params.clubId || req.params.id;
  const userId = req.user.id;

  db.get(
    'SELECT * FROM club_members WHERE club_id = ? AND user_id = ?',
    [clubId, userId],
    (err, membership) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      if (!membership) {
        return res.status(403).json({ error: 'Not a member of this club' });
      }
      req.membership = membership;
      next();
    }
  );
};

const checkClubAdmin = (req, res, next) => {
  const db = getDb();
  const clubId = req.params.clubId || req.params.id;
  const userId = req.user.id;

  db.get(
    `SELECT cm.*, c.creator_id 
     FROM club_members cm 
     JOIN clubs c ON cm.club_id = c.id 
     WHERE cm.club_id = ? AND cm.user_id = ?`,
    [clubId, userId],
    (err, membership) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }
      if (!membership) {
        return res.status(403).json({ error: 'Not a member of this club' });
      }
      if (membership.role !== 'admin' && membership.creator_id !== userId) {
        return res.status(403).json({ error: 'Admin privileges required' });
      }
      req.membership = membership;
      next();
    }
  );
};

module.exports = {
  authenticateToken,
  checkClubMembership,
  checkClubAdmin
};
