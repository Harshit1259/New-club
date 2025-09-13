const express = require('express');
const { getDb } = require('../models/database');
const { authenticateToken, checkClubMembership, checkClubAdmin } = require('../middleware/auth');

const router = express.Router();

// Get all clubs for the authenticated user
router.get('/', authenticateToken, (req, res) => {
  const db = getDb();

  db.all(
    `SELECT c.*, cm.role, cm.total_contributed, cm.joined_at,
            u.full_name as creator_name
     FROM clubs c
     JOIN club_members cm ON c.id = cm.club_id
     JOIN users u ON c.creator_id = u.id
     WHERE cm.user_id = ?
     ORDER BY c.created_at DESC`,
    [req.user.id],
    (err, clubs) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      res.json({ clubs });
    }
  );
});

// Get specific club details
router.get('/:id', authenticateToken, checkClubMembership, (req, res) => {
  const db = getDb();
  const clubId = req.params.id;

  db.get(
    `SELECT c.*, u.full_name as creator_name
     FROM clubs c
     JOIN users u ON c.creator_id = u.id
     WHERE c.id = ?`,
    [clubId],
    (err, club) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (!club) {
        return res.status(404).json({ error: 'Club not found' });
      }

      // Get club members
      db.all(
        `SELECT cm.*, u.full_name, u.username
         FROM club_members cm
         JOIN users u ON cm.user_id = u.id
         WHERE cm.club_id = ?
         ORDER BY cm.joined_at ASC`,
        [clubId],
        (err, members) => {
          if (err) {
            return res.status(500).json({ error: 'Database error' });
          }

          res.json({
            club: {
              ...club,
              members
            }
          });
        }
      );
    }
  );
});

// Create new club
router.post('/', authenticateToken, (req, res) => {
  const { name, description } = req.body;
  const db = getDb();

  if (!name || name.trim().length === 0) {
    return res.status(400).json({ error: 'Club name is required' });
  }

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    // Create the club
    db.run(
      'INSERT INTO clubs (name, description, creator_id) VALUES (?, ?, ?)',
      [name.trim(), description || '', req.user.id],
      function(err) {
        if (err) {
          db.run('ROLLBACK');
          return res.status(500).json({ error: 'Failed to create club' });
        }

        const clubId = this.lastID;

        // Add creator as admin member
        db.run(
          'INSERT INTO club_members (club_id, user_id, role) VALUES (?, ?, ?)',
          [clubId, req.user.id, 'admin'],
          function(err) {
            if (err) {
              db.run('ROLLBACK');
              return res.status(500).json({ error: 'Failed to add creator as member' });
            }

            db.run('COMMIT');

            // Emit real-time update
            req.io.emit('club-created', {
              clubId,
              name,
              creatorId: req.user.id
            });

            res.status(201).json({
              message: 'Club created successfully',
              club: {
                id: clubId,
                name,
                description,
                creator_id: req.user.id,
                total_balance: 0,
                member_count: 1
              }
            });
          }
        );
      }
    );
  });
});

// Join a club (with invite code or club ID)
router.post('/:id/join', authenticateToken, (req, res) => {
  const db = getDb();
  const clubId = req.params.id;
  const userId = req.user.id;

  // Check if club exists
  db.get('SELECT * FROM clubs WHERE id = ?', [clubId], (err, club) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    if (!club) {
      return res.status(404).json({ error: 'Club not found' });
    }

    // Check if already a member
    db.get(
      'SELECT * FROM club_members WHERE club_id = ? AND user_id = ?',
      [clubId, userId],
      (err, existingMembership) => {
        if (err) {
          return res.status(500).json({ error: 'Database error' });
        }

        if (existingMembership) {
          return res.status(400).json({ error: 'Already a member of this club' });
        }

        // Add user as member
        db.serialize(() => {
          db.run('BEGIN TRANSACTION');

          db.run(
            'INSERT INTO club_members (club_id, user_id, role) VALUES (?, ?, ?)',
            [clubId, userId, 'member'],
            function(err) {
              if (err) {
                db.run('ROLLBACK');
                return res.status(500).json({ error: 'Failed to join club' });
              }

              // Update member count
              db.run(
                'UPDATE clubs SET member_count = member_count + 1 WHERE id = ?',
                [clubId],
                function(err) {
                  if (err) {
                    db.run('ROLLBACK');
                    return res.status(500).json({ error: 'Failed to update member count' });
                  }

                  db.run('COMMIT');

                  // Emit real-time update
                  req.io.to(`club-${clubId}`).emit('member-joined', {
                    clubId,
                    userId,
                    username: req.user.username
                  });

                  res.json({
                    message: 'Successfully joined the club',
                    membership: {
                      club_id: clubId,
                      user_id: userId,
                      role: 'member'
                    }
                  });
                }
              );
            }
          );
        });
      }
    );
  });
});

// Update club details (admin only)
router.put('/:id', authenticateToken, checkClubAdmin, (req, res) => {
  const { name, description } = req.body;
  const db = getDb();
  const clubId = req.params.id;

  if (!name || name.trim().length === 0) {
    return res.status(400).json({ error: 'Club name is required' });
  }

  db.run(
    'UPDATE clubs SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [name.trim(), description || '', clubId],
    function(err) {
      if (err) {
        return res.status(500).json({ error: 'Failed to update club' });
      }

      // Emit real-time update
      req.io.to(`club-${clubId}`).emit('club-updated', {
        clubId,
        name,
        description
      });

      res.json({ message: 'Club updated successfully' });
    }
  );
});

// Remove member from club (admin only)
router.delete('/:id/members/:userId', authenticateToken, checkClubAdmin, (req, res) => {
  const db = getDb();
  const clubId = req.params.id;
  const userIdToRemove = req.params.userId;

  // Cannot remove the creator
  db.get('SELECT creator_id FROM clubs WHERE id = ?', [clubId], (err, club) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    if (club.creator_id == userIdToRemove) {
      return res.status(400).json({ error: 'Cannot remove club creator' });
    }

    db.serialize(() => {
      db.run('BEGIN TRANSACTION');

      db.run(
        'DELETE FROM club_members WHERE club_id = ? AND user_id = ?',
        [clubId, userIdToRemove],
        function(err) {
          if (err) {
            db.run('ROLLBACK');
            return res.status(500).json({ error: 'Failed to remove member' });
          }

          if (this.changes === 0) {
            db.run('ROLLBACK');
            return res.status(404).json({ error: 'Member not found' });
          }

          // Update member count
          db.run(
            'UPDATE clubs SET member_count = member_count - 1 WHERE id = ?',
            [clubId],
            function(err) {
              if (err) {
                db.run('ROLLBACK');
                return res.status(500).json({ error: 'Failed to update member count' });
              }

              db.run('COMMIT');

              // Emit real-time update
              req.io.to(`club-${clubId}`).emit('member-removed', {
                clubId,
                userId: userIdToRemove
              });

              res.json({ message: 'Member removed successfully' });
            }
          );
        }
      );
    });
  });
});

// Leave club
router.post('/:id/leave', authenticateToken, checkClubMembership, (req, res) => {
  const db = getDb();
  const clubId = req.params.id;
  const userId = req.user.id;

  // Check if user is the creator
  db.get('SELECT creator_id FROM clubs WHERE id = ?', [clubId], (err, club) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    if (club.creator_id == userId) {
      return res.status(400).json({ error: 'Club creator cannot leave. Transfer ownership or delete the club.' });
    }

    db.serialize(() => {
      db.run('BEGIN TRANSACTION');

      db.run(
        'DELETE FROM club_members WHERE club_id = ? AND user_id = ?',
        [clubId, userId],
        function(err) {
          if (err) {
            db.run('ROLLBACK');
            return res.status(500).json({ error: 'Failed to leave club' });
          }

          // Update member count
          db.run(
            'UPDATE clubs SET member_count = member_count - 1 WHERE id = ?',
            [clubId],
            function(err) {
              if (err) {
                db.run('ROLLBACK');
                return res.status(500).json({ error: 'Failed to update member count' });
              }

              db.run('COMMIT');

              // Emit real-time update
              req.io.to(`club-${clubId}`).emit('member-left', {
                clubId,
                userId,
                username: req.user.username
              });

              res.json({ message: 'Successfully left the club' });
            }
          );
        }
      );
    });
  });
});

module.exports = router;
