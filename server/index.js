const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { 
    cors: { origin: 'http://localhost:4200' } 
});

const PORT = 3000;
const dataPath = path.join(__dirname, 'data.json');

// ==========================================
// UTILITY FUNCTIONS
// ==========================================
function readData() {
    const rawData = fs.readFileSync(dataPath, 'utf8');
    return JSON.parse(rawData);
}

function writeData(data) {
    fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
}

// ==========================================
// AUTHENTICATION ENDPOINTS
// ==========================================

// 1. BOOTSTRAP ENDPOINT (Runs once to create Super Admin)
app.post('/api/auth/bootstrap', async (req, res) => {
    let data = readData();
    
    // Check if the bootstrap process has already been run
    if (data.users && data.users.length > 0) {
        return res.status(403).json({ message: "Bootstrap disabled: Users already exist in the system." });
    }

    // Hash the password before saving
    const hashedPassword = await bcrypt.hash("SuperAdmin1", 10);

    const superAdmin = {
        email: "admin@fabulari.com",
        firstName: "Super",
        lastName: "Admin",
        age: 99,
        password: hashedPassword,
        role: "Super Admin",
        profileImage: "default.png",
        groups: []
    };

    data.users.push(superAdmin);
    writeData(data);

    res.status(201).json({ message: "Super Admin bootstrapped successfully!", user: superAdmin });
});


// 2. LOGIN ENDPOINT
app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    let data = readData();

    const user = data.users.find(u => u.email === email);
    if (!user) {
        return res.status(401).json({ message: "Invalid email or password." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
        return res.status(401).json({ message: "Invalid email or password." });
    }

    // Strip password before sending user object back
    const { password: userPassword, ...userWithoutPassword } = user;
    
    res.status(200).json({ 
        message: "Login successful", 
        user: userWithoutPassword 
    });
});


// 3. REGISTER ENDPOINT (Standard Users)
app.post('/api/auth/register', async (req, res) => {
    const { email, firstName, lastName, age, password } = req.body;
    let data = readData();

    // Check if user already exists
    if (data.users.find(u => u.email === email)) {
        return res.status(400).json({ message: "Email is already registered." });
    }

    // Enforce Password Rules: Alphanumeric, min 8 chars, at least 1 uppercase
    const passwordRegex = /^(?=.*[A-Z])[A-Za-z0-9]{8,}$/;
    if (!passwordRegex.test(password)) {
        return res.status(400).json({ 
            message: "Password must be at least 8 characters, alphanumeric, and contain an uppercase letter." 
        });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const newUser = {
        email: email,
        firstName: firstName,
        lastName: lastName,
        age: age,
        password: hashedPassword,
        role: "User", // Defaults to standard user
        profileImage: "default.png",
        groups: []
    };

    data.users.push(newUser);
    writeData(data);

    // Strip password before returning
    const { password: userPassword, ...userWithoutPassword } = newUser;
    res.status(201).json({ message: "User registered successfully", user: userWithoutPassword });
});

// ==========================================
// ADMIN QUEUE ENDPOINTS
// ==========================================

// POST a new internal request
app.post('/api/requests', (req, res) => {
    const { senderEmail, targetEmail, requestType, groupId } = req.body;
    let data = readData();

    // Ensure the requests array exists
    if (!data.requests) {
        data.requests = [];
    }

    const newRequest = {
        id: Date.now(),
        senderEmail,
        targetEmail, // Super Admin or specific Group Admin
        requestType, // e.g., "group_join", "group_create", "user_ban"
        groupId, // Null if it's a system-wide request
        status: "pending",
        timestamp: new Date().toISOString()
    };

    data.requests.push(newRequest);
    writeData(data);
    res.status(201).json({ message: "Request submitted successfully", request: newRequest });
});

// GET all pending requests
app.get('/api/requests', (req, res) => {
    const data = readData();
    res.json(data.requests || []);
});

// POST to update request status (Approve/Reject)
app.post('/api/requests/:id/status', (req, res) => {
    const { id } = req.params;
    const { status } = req.body;
    let data = readData();

    const request = data.requests.find(r => r.id == id);
    if (request) {
        request.status = status;
        writeData(data);
        res.json({ message: "Status updated" });
    } else {
        res.status(404).json({ message: "Request not found" });
    }
});

// ==========================================
// SOCKET.IO & SERVER INIT
// ==========================================
io.on('connection', (socket) => {
    console.log('A user connected to real-time chat');
    
    socket.on('disconnect', () => {
        console.log('User disconnected');
    });
});

server.listen(PORT, () => {
    console.log(`Fabulari backend running on http://localhost:${PORT}`);
});

// ==========================================
// USER MANAGEMENT ENDPOINTS
// ==========================================

// GET all users (Super Admin feature)
app.get('/api/users', (req, res) => {
    let data = readData();
    // Strip passwords before sending to the client
    const safeUsers = data.users.map(u => {
        const { password, ...safeUser } = u;
        return safeUser;
    });
    res.status(200).json(safeUsers);
});

// DELETE a user by email (Super Admin feature)
app.delete('/api/users/:email', (req, res) => {
    const emailToDelete = req.params.email;
    let data = readData();
    
    const initialLength = data.users.length;
    data.users = data.users.filter(u => u.email !== emailToDelete);
    
    if (data.users.length === initialLength) {
        return res.status(404).json({ message: "User not found." });
    }
    
    writeData(data);
    res.status(200).json({ message: `User ${emailToDelete} successfully deleted from the system.` });
});

// ==========================================
// GROUP MANAGEMENT ENDPOINTS
// ==========================================

// GET all existing groups
app.get('/api/groups', (req, res) => {
    res.status(200).json(readData().groups);
});

// POST to create a new group (Super Admin actioning a request)
app.post('/api/groups', (req, res) => {
    const { title, description, ageLimit, suggestedTheme, assignedAdminEmail } = req.body;
    let data = readData();

    const newGroup = {
        id: Date.now(), // Generate a simple unique ID for Phase 1
        title: title.substring(0, 30), // Enforce 30 character limit
        description: description.substring(0, 250), // Enforce 250 character limit
        ageLimit: ageLimit,
        suggestedTheme: suggestedTheme || "dark",
        groupAdmins: [assignedAdminEmail],
        members: [assignedAdminEmail],
        channels: []
    };

    data.groups.push(newGroup);
    writeData(data);
    res.status(201).json({ message: "Group created successfully", group: newGroup });
});