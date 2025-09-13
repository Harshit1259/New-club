# Investment Club Platform

A comprehensive platform for small investment clubs to pool money, vote on investments, and track portfolio performance.

## Features

- **Club Management**: Create and join investment clubs
- **User Authentication**: Secure login and registration
- **Contribution Tracking**: Monitor member contributions to the club wallet
- **Voting System**: Democratic decision-making for investment proposals
- **Portfolio Management**: Track investments, returns, gains, and losses
- **Real-time Updates**: Live notifications and updates
- **Responsive Design**: Works on desktop and mobile devices

## Tech Stack

- **Frontend**: React.js with modern UI components
- **Backend**: Node.js with Express.js
- **Database**: SQLite for simplicity
- **Real-time**: Socket.io for live updates
- **Authentication**: JWT tokens with bcrypt password hashing

## Installation

1. Install all dependencies:
   ```bash
   npm run install-all
   ```

2. Create a `.env` file in the root directory:
   ```
   JWT_SECRET=your_jwt_secret_here
   PORT=5000
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```

The application will be available at:
- Frontend: http://localhost:3000
- Backend API: http://localhost:5000

## Project Structure

```
investment-club/
├── client/                 # React frontend
│   ├── src/
│   │   ├── components/     # Reusable components
│   │   ├── pages/         # Page components
│   │   ├── services/      # API services
│   │   └── utils/         # Utility functions
├── server/                # Node.js backend
│   ├── models/           # Database models
│   ├── routes/           # API routes
│   ├── middleware/       # Custom middleware
│   └── utils/            # Server utilities
└── database/             # SQLite database files
```

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - User login

### Clubs
- `GET /api/clubs` - Get user's clubs
- `POST /api/clubs` - Create new club
- `POST /api/clubs/:id/join` - Join a club

### Contributions
- `GET /api/clubs/:id/contributions` - Get club contributions
- `POST /api/clubs/:id/contribute` - Add contribution

### Investments
- `GET /api/clubs/:id/investments` - Get club investments
- `POST /api/clubs/:id/investments` - Propose investment
- `POST /api/investments/:id/vote` - Vote on investment

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## License

MIT License
