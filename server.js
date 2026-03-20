import express from 'express';
import cors from 'cors';
import fetch from 'node-fetch';
import path from 'path';
import { fileURLToPath } from 'url';
import cookieParser from 'cookie-parser';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 3000;

// Pre-configured credentials
const GODADDY_KEY = process.env.GODADDY_KEY || '9EXf54jTZYU_LkPh5Szqt2wT6QYNuzR4xP';
const GODADDY_SECRET = process.env.GODADDY_SECRET || 'AygY6XuCKHNx4xmH66n53c';
const DOMAIN = 'ahmedia.co';
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || 'ahmedia2024';

// Middleware
app.use(cors());
app.use(express.json());
app.use(cookieParser());

// Password protection middleware
app.use((req, res, next) => {
  // Skip password check for API endpoints
  if (req.path.startsWith('/api/')) {
    return next();
  }
  
  // Check for password in query
  if (req.query.password === DASHBOARD_PASSWORD) {
    res.cookie('authenticated', 'true', { httpOnly: true, maxAge: 24 * 60 * 60 * 1000 });
    return res.redirect('/');
  }
  
  // Check if already authenticated
  if (req.cookies.authenticated === 'true') {
    return next();
  }
  
  // If accessing dashboard without password, show login
  if (req.path === '/' || req.path === '') {
    return res.send(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>AH Media - Login</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); }
          .login-box { background: white; padding: 40px; border-radius: 10px; box-shadow: 0 10px 40px rgba(0,0,0,0.2); text-align: center; max-width: 400px; }
          h1 { color: #333; margin-bottom: 10px; font-size: 1.8em; }
          .subtitle { color: #999; margin-bottom: 30px; font-size: 0.95em; }
          input { width: 100%; padding: 12px; margin-bottom: 20px; border: 2px solid #e0e0e0; border-radius: 6px; font-size: 1em; box-sizing: border-box; }
          input:focus { outline: none; border-color: #667eea; }
          button { width: 100%; padding: 12px; background: #667eea; color: white; border: none; border-radius: 6px; font-size: 1em; font-weight: 600; cursor: pointer; transition: all 0.3s; }
          button:hover { background: #5568d3; transform: translateY(-2px); }
          .error { color: #d32f2f; margin-bottom: 20px; font-size: 0.95em; }
        </style>
      </head>
      <body>
        <div class="login-box">
          <h1>🔐 AH Media</h1>
          <p class="subtitle">Subdomain Manager</p>
          <form method="GET">
            <input type="password" name="password" placeholder="Enter password" required autofocus>
            <button type="submit">Login</button>
          </form>
        </div>
      </body>
      </html>
    `);
  }
  
  next();
});

// Serve static files (dashboard)
app.use(express.static(__dirname));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

// Create or update CNAME record
app.post('/api/create-subdomain', async (req, res) => {
  try {
    const { subdomain, target } = req.body;

    // Validation
    if (!subdomain || !target) {
      return res.status(400).json({ error: 'Missing subdomain or target' });
    }

    // Validate subdomain format
    if (!/^[a-z0-9-]+$/.test(subdomain)) {
      return res.status(400).json({ error: 'Invalid subdomain format' });
    }

    if (subdomain.startsWith('-') || subdomain.endsWith('-')) {
      return res.status(400).json({ error: 'Subdomain cannot start or end with hyphen' });
    }

    if (subdomain.length < 3 || subdomain.length > 63) {
      return res.status(400).json({ error: 'Subdomain must be 3-63 characters' });
    }

    // Clean target URL
    let cleanTarget = target;
    if (cleanTarget.includes('://')) {
      cleanTarget = cleanTarget.split('://')[1];
    }
    if (cleanTarget.endsWith('/')) {
      cleanTarget = cleanTarget.slice(0, -1);
    }

    // Make GoDaddy API request
    const url = `https://api.godaddy.com/v1/domains/${DOMAIN}/records/CNAME/${subdomain}`;
    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        'Authorization': `sso-key ${GODADDY_KEY}:${GODADDY_SECRET}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        {
          type: 'CNAME',
          name: subdomain,
          data: cleanTarget,
          ttl: 600
        }
      ])
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('GoDaddy API Error:', errorData);
      
      if (response.status === 401) {
        return res.status(401).json({ error: 'Invalid GoDaddy credentials' });
      } else if (response.status === 404) {
        return res.status(404).json({ error: 'Domain not found' });
      } else {
        return res.status(response.status).json({ 
          error: errorData.message || 'Failed to create subdomain' 
        });
      }
    }

    res.json({ 
      success: true, 
      message: `Subdomain ${subdomain}.${DOMAIN} created successfully`,
      subdomain: subdomain,
      target: cleanTarget
    });

  } catch (error) {
    console.error('Server Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Get existing records (for reference)
app.get('/api/records', async (req, res) => {
  try {
    const url = `https://api.godaddy.com/v1/domains/${DOMAIN}/records`;
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': `sso-key ${GODADDY_KEY}:${GODADDY_SECRET}`,
        'Content-Type': 'application/json',
      }
    });

    if (!response.ok) {
      return res.status(response.status).json({ error: 'Failed to fetch records' });
    }

    const records = await response.json();
    const cnameRecords = records.filter(r => r.type === 'CNAME');
    
    res.json({ records: cnameRecords });

  } catch (error) {
    console.error('Server Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Serve dashboard
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard-backend.html'));
});

// Start server
app.listen(PORT, () => {
  console.log(`
╔════════════════════════════════════════════════════════╗
║   AH Media Subdomain Manager - Backend Server         ║
╠════════════════════════════════════════════════════════╣
║                                                        ║
║   ✓ Server running on: http://localhost:${PORT}         ║
║   ✓ Dashboard: http://localhost:${PORT}                 ║
║   ✓ API: http://localhost:${PORT}/api/create-subdomain  ║
║                                                        ║
║   Press Ctrl+C to stop the server                      ║
║                                                        ║
╚════════════════════════════════════════════════════════╝
  `);
});
