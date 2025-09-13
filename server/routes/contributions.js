const express = require('express');
const { getDb } = require('../models/database');
const { authenticateToken, checkClubMembership } = require('../middleware/auth');

const router = express.Router();

// Get contributions for a specific club
router.get('/club/:clubId', authenticateToken, checkClubMembership, (req, res) => {
  const db = getDb();
  const clubId = req.params.clubId;

  db.all(
    `SELECT c.*, u.full_name, u.username
     FROM contributions c
     JOIN users u ON c.user_id = u.id
     WHERE c.club_id = ?
     ORDER BY c.created_at DESC`,
    [clubId],
    (err, contributions) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      res.json({ contributions });
    }
  );
});

// Get user's contributions to a specific club
router.get('/club/:clubId/user', authenticateToken, checkClubMembership, (req, res) => {
  const db = getDb();
  const clubId = req.params.clubId;
  const userId = req.user.id;

  db.all(
    'SELECT * FROM contributions WHERE club_id = ? AND user_id = ? ORDER BY created_at DESC',
    [clubId, userId],
    (err, contributions) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      res.json({ contributions });
    }
  );
});

// Add contribution to club
router.post('/club/:clubId', authenticateToken, checkClubMembership, (req, res) => {
  const { amount, description } = req.body;
  const db = getDb();
  const clubId = req.params.clubId;
  const userId = req.user.id;

  if (!amount || amount <= 0) {
    return res.status(400).json({ error: 'Valid contribution amount is required' });
  }

  const contributionAmount = parseFloat(amount);

  db.serialize(() => {
    db.run('BEGIN TRANSACTION');

    // Add contribution record
    db.run(
      'INSERT INTO contributions (club_id, user_id, amount, description, transaction_type) VALUES (?, ?, ?, ?, ?)',
      [clubId, userId, contributionAmount, description || '', 'deposit'],
      function(err) {
        if (err) {
          db.run('ROLLBACK');
          return res.status(500).json({ error: 'Failed to add contribution' });
        }

        const contributionId = this.lastID;

        // Update club total balance
        db.run(
          'UPDATE clubs SET total_balance = total_balance + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [contributionAmount, clubId],
          function(err) {
            if (err) {
              db.run('ROLLBACK');
              return res.status(500).json({ error: 'Failed to update club balance' });
            }

            // Update member's total contributed
            db.run(
              'UPDATE club_members SET total_contributed = total_contributed + ? WHERE club_id = ? AND user_id = ?',
              [contributionAmount, clubId, userId],
              function(err) {
                if (err) {
                  db.run('ROLLBACK');
                  return res.status(500).json({ error: 'Failed to update member contribution' });
                }

                db.run('COMMIT');

                // Get updated club balance
                db.get('SELECT total_balance FROM clubs WHERE id = ?', [clubId], (err, club) => {
                  if (err) {
                    return res.status(500).json({ error: 'Database error' });
                  }

                  // Emit real-time update
                  req.io.to(`club-${clubId}`).emit('contribution-added', {
                    clubId,
                    contributionId,
                    userId,
                    username: req.user.username,
                    amount: contributionAmount,
                    description,
                    newBalance: club.total_balance
                  });

                  res.status(201).json({
                    message: 'Contribution added successfully',
                    contribution: {
                      id: contributionId,
                      club_id: clubId,
                      user_id: userId,
                      amount: contributionAmount,
                      description,
                      transaction_type: 'deposit'
                    },
                    newBalance: club.total_balance
                  });
                });
              }
            );
          }
        );
      }
    );
  });
});

// Get club wallet summary
router.get('/club/:clubId/wallet', authenticateToken, checkClubMembership, (req, res) => {
  const db = getDb();
  const clubId = req.params.clubId;

  // Get club balance and member contributions summary
  db.get(
    'SELECT total_balance FROM clubs WHERE id = ?',
    [clubId],
    (err, club) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      // Get member contribution summary
      db.all(
        `SELECT cm.user_id, u.full_name, u.username, cm.total_contributed,
                ROUND((cm.total_contributed * 100.0 / NULLIF(c.total_balance, 0)), 2) as ownership_percentage
         FROM club_members cm
         JOIN users u ON cm.user_id = u.id
         JOIN clubs c ON cm.club_id = c.id
         WHERE cm.club_id = ?
         ORDER BY cm.total_contributed DESC`,
        [clubId],
        (err, memberContributions) => {
          if (err) {
            return res.status(500).json({ error: 'Database error' });
          }

          // Get recent transactions
          db.all(
            `SELECT c.*, u.full_name, u.username
             FROM contributions c
             JOIN users u ON c.user_id = u.id
             WHERE c.club_id = ?
             ORDER BY c.created_at DESC
             LIMIT 10`,
            [clubId],
            (err, recentTransactions) => {
              if (err) {
                return res.status(500).json({ error: 'Database error' });
              }

              res.json({
                wallet: {
                  totalBalance: club.total_balance,
                  memberContributions,
                  recentTransactions
                }
              });
            }
          );
        }
      );
    }
  );
});

// Withdraw from club (admin only or with voting)
router.post('/club/:clubId/withdraw', authenticateToken, checkClubMembership, (req, res) => {
  const { amount, description, reason } = req.body;
  const db = getDb();
  const clubId = req.params.clubId;
  const userId = req.user.id;

  if (!amount || amount <= 0) {
    return res.status(400).json({ error: 'Valid withdrawal amount is required' });
  }

  const withdrawalAmount = parseFloat(amount);

  // Check if club has sufficient balance
  db.get('SELECT total_balance FROM clubs WHERE id = ?', [clubId], (err, club) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    if (club.total_balance < withdrawalAmount) {
      return res.status(400).json({ error: 'Insufficient club balance' });
    }

    // Check if user is admin or creator
    db.get(
      `SELECT cm.role, c.creator_id
       FROM club_members cm
       JOIN clubs c ON cm.club_id = c.id
       WHERE cm.club_id = ? AND cm.user_id = ?`,
      [clubId, userId],
      (err, membership) => {
        if (err) {
          return res.status(500).json({ error: 'Database error' });
        }

        if (membership.role !== 'admin' && membership.creator_id !== userId) {
          return res.status(403).json({ error: 'Only admins can withdraw funds' });
        }

        db.serialize(() => {
          db.run('BEGIN TRANSACTION');

          // Add withdrawal record
          db.run(
            'INSERT INTO contributions (club_id, user_id, amount, description, transaction_type) VALUES (?, ?, ?, ?, ?)',
            [clubId, userId, -withdrawalAmount, `${reason}: ${description}` || 'Withdrawal', 'withdrawal'],
            function(err) {
              if (err) {
                db.run('ROLLBACK');
                return res.status(500).json({ error: 'Failed to record withdrawal' });
              }

              const withdrawalId = this.lastID;

              // Update club balance
              db.run(
                'UPDATE clubs SET total_balance = total_balance - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
                [withdrawalAmount, clubId],
                function(err) {
                  if (err) {
                    db.run('ROLLBACK');
                    return res.status(500).json({ error: 'Failed to update club balance' });
                  }

                  db.run('COMMIT');

                  // Get updated balance
                  db.get('SELECT total_balance FROM clubs WHERE id = ?', [clubId], (err, updatedClub) => {
                    if (err) {
                      return res.status(500).json({ error: 'Database error' });
                    }

                    // Emit real-time update
                    req.io.to(`club-${clubId}`).emit('withdrawal-made', {
                      clubId,
                      withdrawalId,
                      userId,
                      username: req.user.username,
                      amount: withdrawalAmount,
                      reason,
                      description,
                      newBalance: updatedClub.total_balance
                    });

                    res.json({
                      message: 'Withdrawal completed successfully',
                      withdrawal: {
                        id: withdrawalId,
                        amount: withdrawalAmount,
                        reason,
                        description
                      },
                      newBalance: updatedClub.total_balance
                    });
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

module.exports = router;
