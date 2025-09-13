@echo off
echo Installing Investment Club Platform...
echo.

echo Installing server dependencies...
call npm install
if %errorlevel% neq 0 (
    echo Failed to install server dependencies
    pause
    exit /b 1
)

echo.
echo Installing client dependencies...
cd client
call npm install
if %errorlevel% neq 0 (
    echo Failed to install client dependencies
    pause
    exit /b 1
)

cd ..
echo.
echo Installation completed successfully!
echo.
echo To start the application:
echo 1. Run: npm run dev
echo 2. Open http://localhost:3000 in your browser
echo.
pause
