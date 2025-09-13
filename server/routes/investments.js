const express = require('express');
const { getDb } = require('../models/database');
const { authenticateToken, checkClubMembership } = require('../middleware/auth');

const router = express.Router();

// Get all investment proposals for a club
router.get('/club/:clubId/proposals', authenticateToken, checkClubMembership, (req, res) => {
  const db = getDb();
  const clubId = req.params.clubId;

  db.all(
    `SELECT ip.*, u.full_name as proposer_name, u.username as proposer_username,
            (SELECT COUNT(*) FROM club_members WHERE club_id = ?) as total_members
     FROM investment_proposals ip
     JOIN users u ON ip.proposed_by = u.id
     WHERE ip.club_id = ?
     ORDER BY ip.created_at DESC`,
    [clubId, clubId],
    (err, proposals) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      // Get votes for each proposal
      const proposalIds = proposals.map(p => p.id);
      if (proposalIds.length === 0) {
        return res.json({ proposals: [] });
      }

      db.all(
        `SELECT v.*, u.full_name, u.username
         FROM votes v
         JOIN users u ON v.user_id = u.id
         WHERE v.proposal_id IN (${proposalIds.map(() => '?').join(',')})`,
        proposalIds,
        (err, votes) => {
          if (err) {
            return res.status(500).json({ error: 'Database error' });
          }

          // Group votes by proposal
          const votesByProposal = {};
          votes.forEach(vote => {
            if (!votesByProposal[vote.proposal_id]) {
              votesByProposal[vote.proposal_id] = [];
            }
            votesByProposal[vote.proposal_id].push(vote);
          });

          // Add votes to proposals
          const proposalsWithVotes = proposals.map(proposal => ({
            ...proposal,
            votes: votesByProposal[proposal.id] || [],
            userVote: votesByProposal[proposal.id]?.find(v => v.user_id === req.user.id)?.vote || null
          }));

          res.json({ proposals: proposalsWithVotes });
        }
      );
    }
  );
});

// Create new investment proposal
router.post('/club/:clubId/proposals', authenticateToken, checkClubMembership, (req, res) => {
  const { title, description, amount, investmentType, expectedReturn, riskLevel, votingDeadline } = req.body;
  const db = getDb();
  const clubId = req.params.clubId;
  const userId = req.user.id;

  if (!title || !description || !amount || !investmentType) {
    return res.status(400).json({ error: 'Title, description, amount, and investment type are required' });
  }

  const proposalAmount = parseFloat(amount);

  // Check if club has sufficient balance
  db.get('SELECT total_balance FROM clubs WHERE id = ?', [clubId], (err, club) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }

    if (club.total_balance < proposalAmount) {
      return res.status(400).json({ error: 'Insufficient club balance for this investment' });
    }

    const deadline = votingDeadline ? new Date(votingDeadline).toISOString() : 
                    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days from now

    db.run(
      `INSERT INTO investment_proposals 
       (club_id, proposed_by, title, description, amount, investment_type, expected_return, risk_level, voting_deadline)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [clubId, userId, title, description, proposalAmount, investmentType, expectedReturn || null, riskLevel || 'medium', deadline],
      function(err) {
        if (err) {
          return res.status(500).json({ error: 'Failed to create investment proposal' });
        }

        const proposalId = this.lastID;

        // Emit real-time update
        req.io.to(`club-${clubId}`).emit('proposal-created', {
          clubId,
          proposalId,
          title,
          proposedBy: req.user.username,
          amount: proposalAmount
        });

        res.status(201).json({
          message: 'Investment proposal created successfully',
          proposal: {
            id: proposalId,
            club_id: clubId,
            title,
            description,
            amount: proposalAmount,
            investment_type: investmentType,
            expected_return: expectedReturn,
            risk_level: riskLevel,
            status: 'pending',
            voting_deadline: deadline
          }
        });
      }
    );
  });
});

// Vote on investment proposal
router.post('/:proposalId/vote', authenticateToken, (req, res) => {
  const { vote } = req.body;
  const db = getDb();
  const proposalId = req.params.proposalId;
  const userId = req.user.id;

  if (!vote || !['for', 'against'].includes(vote)) {
    return res.status(400).json({ error: 'Vote must be "for" or "against"' });
  }

  // Check if user is member of the club and proposal exists
  db.get(
    `SELECT ip.*, cm.user_id
     FROM investment_proposals ip
     JOIN club_members cm ON ip.club_id = cm.club_id
     WHERE ip.id = ? AND cm.user_id = ?`,
    [proposalId, userId],
    (err, proposal) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (!proposal) {
        return res.status(404).json({ error: 'Proposal not found or you are not a member of this club' });
      }

      if (proposal.status !== 'pending') {
        return res.status(400).json({ error: 'Voting is closed for this proposal' });
      }

      // Check if voting deadline has passed
      if (new Date() > new Date(proposal.voting_deadline)) {
        return res.status(400).json({ error: 'Voting deadline has passed' });
      }

      db.serialize(() => {
        db.run('BEGIN TRANSACTION');

        // Insert or update vote
        db.run(
          'INSERT OR REPLACE INTO votes (proposal_id, user_id, vote) VALUES (?, ?, ?)',
          [proposalId, userId, vote],
          function(err) {
            if (err) {
              db.run('ROLLBACK');
              return res.status(500).json({ error: 'Failed to record vote' });
            }

            // Update vote counts in proposal
            db.all(
              'SELECT vote, COUNT(*) as count FROM votes WHERE proposal_id = ? GROUP BY vote',
              [proposalId],
              (err, voteCounts) => {
                if (err) {
                  db.run('ROLLBACK');
                  return res.status(500).json({ error: 'Database error' });
                }

                let votesFor = 0;
                let votesAgainst = 0;

                voteCounts.forEach(vc => {
                  if (vc.vote === 'for') votesFor = vc.count;
                  if (vc.vote === 'against') votesAgainst = vc.count;
                });

                db.run(
                  'UPDATE investment_proposals SET votes_for = ?, votes_against = ? WHERE id = ?',
                  [votesFor, votesAgainst, proposalId],
                  function(err) {
                    if (err) {
                      db.run('ROLLBACK');
                      return res.status(500).json({ error: 'Failed to update vote counts' });
                    }

                    // Check if we should auto-execute the proposal
                    db.get(
                      'SELECT COUNT(*) as total_members FROM club_members WHERE club_id = ?',
                      [proposal.club_id],
                      (err, memberCount) => {
                        if (err) {
                          db.run('ROLLBACK');
                          return res.status(500).json({ error: 'Database error' });
                        }

                        const totalMembers = memberCount.total_members;
                        const majorityNeeded = Math.ceil(totalMembers / 2);

                        let newStatus = 'pending';
                        if (votesFor >= majorityNeeded) {
                          newStatus = 'approved';
                        } else if (votesAgainst >= majorityNeeded) {
                          newStatus = 'rejected';
                        }

                        if (newStatus !== 'pending') {
                          db.run(
                            'UPDATE investment_proposals SET status = ? WHERE id = ?',
                            [newStatus, proposalId],
                            function(err) {
                              if (err) {
                                db.run('ROLLBACK');
                                return res.status(500).json({ error: 'Failed to update proposal status' });
                              }

                              db.run('COMMIT');

                              // Emit real-time update
                              req.io.to(`club-${proposal.club_id}`).emit('vote-cast', {
                                proposalId,
                                userId,
                                username: req.user.username,
                                vote,
                                votesFor,
                                votesAgainst,
                                newStatus
                              });

                              res.json({
                                message: 'Vote recorded successfully',
                                vote: {
                                  proposal_id: proposalId,
                                  user_id: userId,
                                  vote
                                },
                                voteCounts: { for: votesFor, against: votesAgainst },
                                proposalStatus: newStatus
                              });
                            }
                          );
                        } else {
                          db.run('COMMIT');

                          // Emit real-time update
                          req.io.to(`club-${proposal.club_id}`).emit('vote-cast', {
                            proposalId,
                            userId,
                            username: req.user.username,
                            vote,
                            votesFor,
                            votesAgainst,
                            newStatus
                          });

                          res.json({
                            message: 'Vote recorded successfully',
                            vote: {
                              proposal_id: proposalId,
                              user_id: userId,
                              vote
                            },
                            voteCounts: { for: votesFor, against: votesAgainst },
                            proposalStatus: newStatus
                          });
                        }
                      }
                    );
                  }
                );
              }
            );
          }
        );
      });
    }
  );
});

// Execute approved investment proposal
router.post('/:proposalId/execute', authenticateToken, (req, res) => {
  const db = getDb();
  const proposalId = req.params.proposalId;
  const userId = req.user.id;

  // Check if user is admin and proposal is approved
  db.get(
    `SELECT ip.*, cm.role, c.creator_id, c.total_balance
     FROM investment_proposals ip
     JOIN club_members cm ON ip.club_id = cm.club_id
     JOIN clubs c ON ip.club_id = c.id
     WHERE ip.id = ? AND cm.user_id = ?`,
    [proposalId, userId],
    (err, proposal) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (!proposal) {
        return res.status(404).json({ error: 'Proposal not found' });
      }

      if (proposal.role !== 'admin' && proposal.creator_id !== userId) {
        return res.status(403).json({ error: 'Only admins can execute investments' });
      }

      if (proposal.status !== 'approved') {
        return res.status(400).json({ error: 'Only approved proposals can be executed' });
      }

      if (proposal.total_balance < proposal.amount) {
        return res.status(400).json({ error: 'Insufficient club balance' });
      }

      db.serialize(() => {
        db.run('BEGIN TRANSACTION');

        // Create investment record
        db.run(
          `INSERT INTO investments 
           (club_id, proposal_id, title, amount_invested, current_value, investment_type, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [proposal.club_id, proposalId, proposal.title, proposal.amount, proposal.amount, proposal.investment_type, proposal.description],
          function(err) {
            if (err) {
              db.run('ROLLBACK');
              return res.status(500).json({ error: 'Failed to create investment' });
            }

            const investmentId = this.lastID;

            // Update club balance
            db.run(
              'UPDATE clubs SET total_balance = total_balance - ? WHERE id = ?',
              [proposal.amount, proposal.club_id],
              function(err) {
                if (err) {
                  db.run('ROLLBACK');
                  return res.status(500).json({ error: 'Failed to update club balance' });
                }

                // Update proposal status
                db.run(
                  'UPDATE investment_proposals SET status = ?, executed_at = CURRENT_TIMESTAMP WHERE id = ?',
                  ['executed', proposalId],
                  function(err) {
                    if (err) {
                      db.run('ROLLBACK');
                      return res.status(500).json({ error: 'Failed to update proposal status' });
                    }

                    // Add investment transaction
                    db.run(
                      'INSERT INTO investment_transactions (investment_id, transaction_type, amount, transaction_date) VALUES (?, ?, ?, CURRENT_TIMESTAMP)',
                      [investmentId, 'buy', proposal.amount],
                      function(err) {
                        if (err) {
                          db.run('ROLLBACK');
                          return res.status(500).json({ error: 'Failed to record investment transaction' });
                        }

                        db.run('COMMIT');

                        // Emit real-time update
                        req.io.to(`club-${proposal.club_id}`).emit('investment-executed', {
                          clubId: proposal.club_id,
                          investmentId,
                          proposalId,
                          title: proposal.title,
                          amount: proposal.amount,
                          executedBy: req.user.username
                        });

                        res.json({
                          message: 'Investment executed successfully',
                          investment: {
                            id: investmentId,
                            club_id: proposal.club_id,
                            title: proposal.title,
                            amount_invested: proposal.amount,
                            current_value: proposal.amount,
                            investment_type: proposal.investment_type
                          }
                        });
                      }
                    );
                  }
                );
              }
            );
          }
        );
      });
    }
  );
});

// Get club investments
router.get('/club/:clubId', authenticateToken, checkClubMembership, (req, res) => {
  const db = getDb();
  const clubId = req.params.clubId;

  db.all(
    `SELECT i.*, 
            ROUND(((i.current_value - i.amount_invested) / i.amount_invested) * 100, 2) as return_percentage,
            ROUND(i.current_value - i.amount_invested, 2) as profit_loss
     FROM investments i
     WHERE i.club_id = ? AND i.status = 'active'
     ORDER BY i.purchase_date DESC`,
    [clubId],
    (err, investments) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      // Calculate portfolio summary
      const totalInvested = investments.reduce((sum, inv) => sum + inv.amount_invested, 0);
      const totalCurrentValue = investments.reduce((sum, inv) => sum + inv.current_value, 0);
      const totalProfitLoss = totalCurrentValue - totalInvested;
      const totalReturnPercentage = totalInvested > 0 ? ((totalProfitLoss / totalInvested) * 100) : 0;

      res.json({
        investments,
        portfolio: {
          totalInvested: totalInvested.toFixed(2),
          totalCurrentValue: totalCurrentValue.toFixed(2),
          totalProfitLoss: totalProfitLoss.toFixed(2),
          totalReturnPercentage: totalReturnPercentage.toFixed(2)
        }
      });
    }
  );
});

// Update investment value (admin only)
router.put('/:investmentId/value', authenticateToken, (req, res) => {
  const { currentValue, notes } = req.body;
  const db = getDb();
  const investmentId = req.params.investmentId;
  const userId = req.user.id;

  if (!currentValue || currentValue < 0) {
    return res.status(400).json({ error: 'Valid current value is required' });
  }

  // Check if user is admin of the club
  db.get(
    `SELECT i.*, cm.role, c.creator_id
     FROM investments i
     JOIN club_members cm ON i.club_id = cm.club_id
     JOIN clubs c ON i.club_id = c.id
     WHERE i.id = ? AND cm.user_id = ?`,
    [investmentId, userId],
    (err, investment) => {
      if (err) {
        return res.status(500).json({ error: 'Database error' });
      }

      if (!investment) {
        return res.status(404).json({ error: 'Investment not found' });
      }

      if (investment.role !== 'admin' && investment.creator_id !== userId) {
        return res.status(403).json({ error: 'Only admins can update investment values' });
      }

      db.run(
        'UPDATE investments SET current_value = ?, notes = ?, last_updated = CURRENT_TIMESTAMP WHERE id = ?',
        [parseFloat(currentValue), notes || investment.notes, investmentId],
        function(err) {
          if (err) {
            return res.status(500).json({ error: 'Failed to update investment value' });
          }

          // Emit real-time update
          req.io.to(`club-${investment.club_id}`).emit('investment-updated', {
            clubId: investment.club_id,
            investmentId,
            newValue: parseFloat(currentValue),
            updatedBy: req.user.username
          });

          res.json({
            message: 'Investment value updated successfully',
            investment: {
              id: investmentId,
              current_value: parseFloat(currentValue),
              profit_loss: parseFloat(currentValue) - investment.amount_invested,
              return_percentage: ((parseFloat(currentValue) - investment.amount_invested) / investment.amount_invested * 100).toFixed(2)
            }
          });
        }
      );
    }
  );
});

module.exports = router;
