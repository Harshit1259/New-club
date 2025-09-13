const express = require('express');
const { Club, ClubMember, User, Contribution, InvestmentProposal, Vote, Investment } = require('../models/mongodb');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

// Get all clubs for a user
router.get('/', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.id;

    // Find clubs where user is a member
    const memberships = await ClubMember.find({ userId })
      .populate('clubId', 'name description totalBalance createdAt')
      .populate('userId', 'username fullName');

    const clubs = memberships.map(membership => ({
      id: membership.clubId._id,
      name: membership.clubId.name,
      description: membership.clubId.description,
      totalBalance: membership.clubId.totalBalance,
      role: membership.role,
      totalContributed: membership.totalContributed,
      createdAt: membership.clubId.createdAt,
      memberCount: 0 // Will be populated separately
    }));

    // Get member counts for each club
    for (let club of clubs) {
      const memberCount = await ClubMember.countDocuments({ clubId: club.id });
      club.memberCount = memberCount;
    }

    res.json({ clubs });
  } catch (error) {
    console.error('Error fetching clubs:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create new club
router.post('/', authenticateToken, async (req, res) => {
  try {
    const { name, description } = req.body;
    const userId = req.user.id;

    if (!name || !description) {
      return res.status(400).json({ error: 'Name and description are required' });
    }

    // Create club
    const club = new Club({
      name,
      description,
      creatorId: userId,
      totalBalance: 0
    });

    await club.save();

    // Add creator as admin member
    const membership = new ClubMember({
      clubId: club._id,
      userId,
      role: 'admin',
      totalContributed: 0
    });

    await membership.save();

    res.status(201).json({
      message: 'Club created successfully',
      club: {
        id: club._id,
        name: club.name,
        description: club.description,
        totalBalance: club.totalBalance,
        role: 'admin',
        totalContributed: 0,
        createdAt: club.createdAt,
        memberCount: 1
      }
    });
  } catch (error) {
    console.error('Error creating club:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Join club by ID
router.post('/join', authenticateToken, async (req, res) => {
  try {
    const { clubId } = req.body;
    const userId = req.user.id;

    if (!clubId) {
      return res.status(400).json({ error: 'Club ID is required' });
    }

    // Check if club exists
    const club = await Club.findById(clubId);
    if (!club) {
      return res.status(404).json({ error: 'Club not found' });
    }

    // Check if user is already a member
    const existingMembership = await ClubMember.findOne({ clubId, userId });
    if (existingMembership) {
      return res.status(400).json({ error: 'You are already a member of this club' });
    }

    // Add user as member
    const membership = new ClubMember({
      clubId,
      userId,
      role: 'member',
      totalContributed: 0
    });

    await membership.save();

    res.json({
      message: 'Successfully joined club',
      club: {
        id: club._id,
        name: club.name,
        description: club.description,
        totalBalance: club.totalBalance,
        role: 'member',
        totalContributed: 0,
        createdAt: club.createdAt
      }
    });
  } catch (error) {
    console.error('Error joining club:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Get club details
router.get('/:clubId', authenticateToken, async (req, res) => {
  try {
    const { clubId } = req.params;
    const userId = req.user.id;

    // Check if user is a member
    const membership = await ClubMember.findOne({ clubId, userId });
    if (!membership) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Get club details
    const club = await Club.findById(clubId).populate('creatorId', 'username fullName');

    // Get all members with their details
    const members = await ClubMember.find({ clubId })
      .populate('userId', 'username fullName email')
      .sort({ joinedAt: 1 });

    // Get recent contributions
    const contributions = await Contribution.find({ clubId })
      .populate('userId', 'username fullName')
      .sort({ createdAt: -1 })
      .limit(10);

    // Get investment proposals
    const proposals = await InvestmentProposal.find({ clubId })
      .populate('proposedBy', 'username fullName')
      .sort({ createdAt: -1 });

    // Get investments
    const investments = await Investment.find({ clubId })
      .sort({ createdAt: -1 });

    const clubData = {
      id: club._id,
      name: club.name,
      description: club.description,
      totalBalance: club.totalBalance,
      creatorId: club.creatorId._id,
      createdAt: club.createdAt,
      members: members.map(member => ({
        userId: member.userId._id,
        username: member.userId.username,
        fullName: member.userId.fullName,
        email: member.userId.email,
        role: member.role,
        totalContributed: member.totalContributed,
        joinedAt: member.joinedAt
      })),
      contributions: contributions.map(contrib => ({
        id: contrib._id,
        amount: contrib.amount,
        description: contrib.description,
        userId: contrib.userId._id,
        username: contrib.userId.username,
        fullName: contrib.userId.fullName,
        createdAt: contrib.createdAt
      })),
      proposals: proposals.map(proposal => ({
        id: proposal._id,
        title: proposal.title,
        description: proposal.description,
        amount: proposal.amount,
        symbol: proposal.symbol,
        proposedBy: proposal.proposedBy._id,
        proposedByName: proposal.proposedBy.fullName,
        status: proposal.status,
        votingDeadline: proposal.votingDeadline,
        votesFor: proposal.votesFor,
        votesAgainst: proposal.votesAgainst,
        createdAt: proposal.createdAt
      })),
      investments: investments.map(investment => ({
        id: investment._id,
        symbol: investment.symbol,
        amount: investment.amount,
        shares: investment.shares,
        pricePerShare: investment.pricePerShare,
        currentPrice: investment.currentPrice,
        currentValue: investment.currentValue,
        gainLoss: investment.gainLoss,
        gainLossPercentage: investment.gainLossPercentage,
        createdAt: investment.createdAt
      }))
    };

    res.json({ club: clubData });
  } catch (error) {
    console.error('Error fetching club details:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Add contribution
router.post('/:clubId/contribute', authenticateToken, async (req, res) => {
  try {
    const { clubId } = req.params;
    const { amount, description } = req.body;
    const userId = req.user.id;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Valid amount is required' });
    }

    // Check if user is a member
    const membership = await ClubMember.findOne({ clubId, userId });
    if (!membership) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Create contribution
    const contribution = new Contribution({
      clubId,
      userId,
      amount: parseFloat(amount),
      description: description || `Contribution of $${amount}`
    });

    await contribution.save();

    // Update member's total contribution
    membership.totalContributed += parseFloat(amount);
    await membership.save();

    // Update club's total balance
    await Club.findByIdAndUpdate(clubId, {
      $inc: { totalBalance: parseFloat(amount) }
    });

    res.json({
      message: 'Contribution added successfully',
      contribution: {
        id: contribution._id,
        amount: contribution.amount,
        description: contribution.description,
        createdAt: contribution.createdAt
      }
    });
  } catch (error) {
    console.error('Error adding contribution:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Create investment proposal
router.post('/:clubId/proposals', authenticateToken, async (req, res) => {
  try {
    const { clubId } = req.params;
    const { title, description, amount, symbol } = req.body;
    const userId = req.user.id;

    if (!title || !description || !amount || !symbol) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    // Check if user is a member
    const membership = await ClubMember.findOne({ clubId, userId });
    if (!membership) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if club has enough balance
    const club = await Club.findById(clubId);
    if (club.totalBalance < parseFloat(amount)) {
      return res.status(400).json({ error: 'Insufficient club balance' });
    }

    // Create proposal with voting deadline (7 days from now)
    const votingDeadline = new Date();
    votingDeadline.setDate(votingDeadline.getDate() + 7);

    const proposal = new InvestmentProposal({
      clubId,
      title,
      description,
      amount: parseFloat(amount),
      symbol: symbol.toUpperCase(),
      proposedBy: userId,
      votingDeadline,
      status: 'pending'
    });

    await proposal.save();

    res.status(201).json({
      message: 'Investment proposal created successfully',
      proposal: {
        id: proposal._id,
        title: proposal.title,
        description: proposal.description,
        amount: proposal.amount,
        symbol: proposal.symbol,
        status: proposal.status,
        votingDeadline: proposal.votingDeadline,
        createdAt: proposal.createdAt
      }
    });
  } catch (error) {
    console.error('Error creating proposal:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

// Vote on proposal
router.post('/:clubId/proposals/:proposalId/vote', authenticateToken, async (req, res) => {
  try {
    const { clubId, proposalId } = req.params;
    const { vote } = req.body; // 'for' or 'against'
    const userId = req.user.id;

    if (!vote || !['for', 'against'].includes(vote)) {
      return res.status(400).json({ error: 'Valid vote (for/against) is required' });
    }

    // Check if user is a member
    const membership = await ClubMember.findOne({ clubId, userId });
    if (!membership) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if proposal exists and is pending
    const proposal = await InvestmentProposal.findOne({ _id: proposalId, clubId });
    if (!proposal) {
      return res.status(404).json({ error: 'Proposal not found' });
    }

    if (proposal.status !== 'pending') {
      return res.status(400).json({ error: 'Voting is closed for this proposal' });
    }

    if (new Date() > proposal.votingDeadline) {
      return res.status(400).json({ error: 'Voting deadline has passed' });
    }

    // Check if user already voted
    const existingVote = await Vote.findOne({ proposalId, userId });
    if (existingVote) {
      return res.status(400).json({ error: 'You have already voted on this proposal' });
    }

    // Create vote
    const newVote = new Vote({
      proposalId,
      userId,
      vote
    });

    await newVote.save();

    // Update proposal vote counts
    if (vote === 'for') {
      proposal.votesFor += 1;
    } else {
      proposal.votesAgainst += 1;
    }

    await proposal.save();

    res.json({
      message: 'Vote recorded successfully',
      proposal: {
        id: proposal._id,
        votesFor: proposal.votesFor,
        votesAgainst: proposal.votesAgainst
      }
    });
  } catch (error) {
    console.error('Error voting on proposal:', error);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
