const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || './database/investment_club.db';
const DB_DIR = path.dirname(DB_PATH);

// Ensure database directory exists
if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

const db = new sqlite3.Database(DB_PATH);

const initializeDatabase = () => {
  return new Promise((resolve, reject) => {
    db.serialize(() => {
      // Users table
      db.run(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username VARCHAR(50) UNIQUE NOT NULL,
          email VARCHAR(100) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          full_name VARCHAR(100) NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `);

      // Investment clubs table
      db.run(`
        CREATE TABLE IF NOT EXISTS clubs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name VARCHAR(100) NOT NULL,
          description TEXT,
          creator_id INTEGER NOT NULL,
          total_balance DECIMAL(15,2) DEFAULT 0.00,
          member_count INTEGER DEFAULT 1,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (creator_id) REFERENCES users(id)
        )
      `);

      // Club memberships table
      db.run(`
        CREATE TABLE IF NOT EXISTS club_members (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          club_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          role VARCHAR(20) DEFAULT 'member',
          total_contributed DECIMAL(15,2) DEFAULT 0.00,
          joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          UNIQUE(club_id, user_id)
        )
      `);

      // Contributions table
      db.run(`
        CREATE TABLE IF NOT EXISTS contributions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          club_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          amount DECIMAL(15,2) NOT NULL,
          description TEXT,
          transaction_type VARCHAR(20) DEFAULT 'deposit',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        )
      `);

      // Investment proposals table
      db.run(`
        CREATE TABLE IF NOT EXISTS investment_proposals (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          club_id INTEGER NOT NULL,
          proposed_by INTEGER NOT NULL,
          title VARCHAR(200) NOT NULL,
          description TEXT NOT NULL,
          amount DECIMAL(15,2) NOT NULL,
          investment_type VARCHAR(50) NOT NULL,
          expected_return DECIMAL(5,2),
          risk_level VARCHAR(20) DEFAULT 'medium',
          status VARCHAR(20) DEFAULT 'pending',
          votes_for INTEGER DEFAULT 0,
          votes_against INTEGER DEFAULT 0,
          voting_deadline DATETIME,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          executed_at DATETIME,
          FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
          FOREIGN KEY (proposed_by) REFERENCES users(id)
        )
      `);

      // Votes table
      db.run(`
        CREATE TABLE IF NOT EXISTS votes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          proposal_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          vote VARCHAR(10) NOT NULL CHECK (vote IN ('for', 'against')),
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (proposal_id) REFERENCES investment_proposals(id) ON DELETE CASCADE,
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
          UNIQUE(proposal_id, user_id)
        )
      `);

      // Investments table (executed investments)
      db.run(`
        CREATE TABLE IF NOT EXISTS investments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          club_id INTEGER NOT NULL,
          proposal_id INTEGER,
          title VARCHAR(200) NOT NULL,
          amount_invested DECIMAL(15,2) NOT NULL,
          current_value DECIMAL(15,2) NOT NULL,
          investment_type VARCHAR(50) NOT NULL,
          purchase_date DATETIME DEFAULT CURRENT_TIMESTAMP,
          last_updated DATETIME DEFAULT CURRENT_TIMESTAMP,
          status VARCHAR(20) DEFAULT 'active',
          notes TEXT,
          FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE,
          FOREIGN KEY (proposal_id) REFERENCES investment_proposals(id)
        )
      `);

      // Investment transactions table (for tracking buys/sells)
      db.run(`
        CREATE TABLE IF NOT EXISTS investment_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          investment_id INTEGER NOT NULL,
          transaction_type VARCHAR(20) NOT NULL CHECK (transaction_type IN ('buy', 'sell', 'dividend')),
          amount DECIMAL(15,2) NOT NULL,
          price_per_unit DECIMAL(15,2),
          units DECIMAL(15,4),
          transaction_date DATETIME DEFAULT CURRENT_TIMESTAMP,
          notes TEXT,
          FOREIGN KEY (investment_id) REFERENCES investments(id) ON DELETE CASCADE
        )
      `, (err) => {
        if (err) {
          console.error('Error creating tables:', err);
          reject(err);
        } else {
          console.log('Database initialized successfully');
          resolve();
        }
      });
    });
  });
};

const getDb = () => db;

module.exports = {
  initializeDatabase,
  getDb
};
