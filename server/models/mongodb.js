const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const validator = require('validator');

// User Schema
const userSchema = new mongoose.Schema({
  username: {
    type: String,
    required: [true, 'Username is required'],
    unique: true,
    trim: true,
    minlength: [3, 'Username must be at least 3 characters'],
    maxlength: [30, 'Username cannot exceed 30 characters']
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    validate: [validator.isEmail, 'Please provide a valid email']
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    minlength: [6, 'Password must be at least 6 characters']
  },
  fullName: {
    type: String,
    required: [true, 'Full name is required'],
    trim: true,
    maxlength: [100, 'Full name cannot exceed 100 characters']
  },
  avatar: {
    type: String,
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  lastLogin: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Hash password before saving
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Compare password method
userSchema.methods.comparePassword = async function(candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Club Schema
const clubSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Club name is required'],
    trim: true,
    maxlength: [100, 'Club name cannot exceed 100 characters']
  },
  description: {
    type: String,
    trim: true,
    maxlength: [500, 'Description cannot exceed 500 characters']
  },
  creator: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  totalBalance: {
    type: Number,
    default: 0,
    min: [0, 'Balance cannot be negative']
  },
  memberCount: {
    type: Number,
    default: 1,
    min: [1, 'Club must have at least 1 member']
  },
  isActive: {
    type: Boolean,
    default: true
  },
  settings: {
    votingThreshold: {
      type: Number,
      default: 0.5, // 50% majority
      min: 0.1,
      max: 1
    },
    maxInvestmentAmount: {
      type: Number,
      default: null
    },
    allowMemberProposals: {
      type: Boolean,
      default: true
    }
  }
}, {
  timestamps: true
});

// Club Member Schema
const clubMemberSchema = new mongoose.Schema({
  club: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club',
    required: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  role: {
    type: String,
    enum: ['admin', 'member'],
    default: 'member'
  },
  totalContributed: {
    type: Number,
    default: 0,
    min: [0, 'Contribution cannot be negative']
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, {
  timestamps: true
});

// Ensure unique club-user combination
clubMemberSchema.index({ club: 1, user: 1 }, { unique: true });

// Contribution Schema
const contributionSchema = new mongoose.Schema({
  club: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club',
    required: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  amount: {
    type: Number,
    required: [true, 'Amount is required']
  },
  type: {
    type: String,
    enum: ['deposit', 'withdrawal'],
    default: 'deposit'
  },
  description: {
    type: String,
    trim: true,
    maxlength: [200, 'Description cannot exceed 200 characters']
  },
  status: {
    type: String,
    enum: ['pending', 'completed', 'failed'],
    default: 'completed'
  }
}, {
  timestamps: true
});

// Investment Proposal Schema
const investmentProposalSchema = new mongoose.Schema({
  club: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club',
    required: true
  },
  proposedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  title: {
    type: String,
    required: [true, 'Title is required'],
    trim: true,
    maxlength: [200, 'Title cannot exceed 200 characters']
  },
  description: {
    type: String,
    required: [true, 'Description is required'],
    trim: true,
    maxlength: [1000, 'Description cannot exceed 1000 characters']
  },
  amount: {
    type: Number,
    required: [true, 'Amount is required'],
    min: [0.01, 'Amount must be positive']
  },
  investmentType: {
    type: String,
    required: [true, 'Investment type is required'],
    enum: ['Stocks', 'Bonds', 'ETF', 'Mutual Fund', 'Cryptocurrency', 'Real Estate', 'Commodities', 'Other']
  },
  expectedReturn: {
    type: Number,
    min: [-100, 'Expected return cannot be less than -100%'],
    max: [1000, 'Expected return cannot exceed 1000%']
  },
  riskLevel: {
    type: String,
    enum: ['low', 'medium', 'high'],
    default: 'medium'
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'executed'],
    default: 'pending'
  },
  votingDeadline: {
    type: Date,
    required: true
  },
  votesFor: {
    type: Number,
    default: 0
  },
  votesAgainst: {
    type: Number,
    default: 0
  },
  executedAt: {
    type: Date
  }
}, {
  timestamps: true
});

// Vote Schema
const voteSchema = new mongoose.Schema({
  proposal: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InvestmentProposal',
    required: true
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  vote: {
    type: String,
    enum: ['for', 'against'],
    required: true
  }
}, {
  timestamps: true
});

// Ensure unique proposal-user combination
voteSchema.index({ proposal: 1, user: 1 }, { unique: true });

// Investment Schema
const investmentSchema = new mongoose.Schema({
  club: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Club',
    required: true
  },
  proposal: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'InvestmentProposal'
  },
  title: {
    type: String,
    required: [true, 'Title is required'],
    trim: true,
    maxlength: [200, 'Title cannot exceed 200 characters']
  },
  amountInvested: {
    type: Number,
    required: [true, 'Investment amount is required'],
    min: [0.01, 'Amount must be positive']
  },
  currentValue: {
    type: Number,
    required: [true, 'Current value is required'],
    min: [0, 'Current value cannot be negative']
  },
  investmentType: {
    type: String,
    required: [true, 'Investment type is required']
  },
  status: {
    type: String,
    enum: ['active', 'sold', 'closed'],
    default: 'active'
  },
  notes: {
    type: String,
    trim: true,
    maxlength: [500, 'Notes cannot exceed 500 characters']
  },
  lastUpdated: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Virtual for profit/loss calculation
investmentSchema.virtual('profitLoss').get(function() {
  return this.currentValue - this.amountInvested;
});

investmentSchema.virtual('returnPercentage').get(function() {
  return ((this.currentValue - this.amountInvested) / this.amountInvested * 100).toFixed(2);
});

// Ensure virtuals are included in JSON
investmentSchema.set('toJSON', { virtuals: true });

// Investment Transaction Schema
const investmentTransactionSchema = new mongoose.Schema({
  investment: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Investment',
    required: true
  },
  type: {
    type: String,
    enum: ['buy', 'sell', 'dividend', 'update'],
    required: true
  },
  amount: {
    type: Number,
    required: [true, 'Amount is required']
  },
  pricePerUnit: {
    type: Number,
    min: [0, 'Price per unit cannot be negative']
  },
  units: {
    type: Number,
    min: [0, 'Units cannot be negative']
  },
  notes: {
    type: String,
    trim: true,
    maxlength: [200, 'Notes cannot exceed 200 characters']
  }
}, {
  timestamps: true
});

// Create models
const User = mongoose.model('User', userSchema);
const Club = mongoose.model('Club', clubSchema);
const ClubMember = mongoose.model('ClubMember', clubMemberSchema);
const Contribution = mongoose.model('Contribution', contributionSchema);
const InvestmentProposal = mongoose.model('InvestmentProposal', investmentProposalSchema);
const Vote = mongoose.model('Vote', voteSchema);
const Investment = mongoose.model('Investment', investmentSchema);
const InvestmentTransaction = mongoose.model('InvestmentTransaction', investmentTransactionSchema);

// Database connection
const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true,
    });
    console.log(`MongoDB Connected: ${conn.connection.host}`);
  } catch (error) {
    console.error('Database connection error:', error);
    process.exit(1);
  }
};

module.exports = {
  connectDB,
  User,
  Club,
  ClubMember,
  Contribution,
  InvestmentProposal,
  Vote,
  Investment,
  InvestmentTransaction
};
