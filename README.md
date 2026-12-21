# DevCollab

DevCollab is a small MERN collaboration application. Users can register, create projects, join teams, manage tasks, share snippets, discuss work, and receive real-time updates.

## Simple and concise

The project is intentionally small and easy to explain:

- **Few files:** the backend is one `server.js` file and the React interface is one `App.jsx` file.
- **No separate custom backend/frontend frameworks:** React, Express, Node.js, MongoDB, and Mongoose are used directly.

## Strict MERN stack

This project uses only the core MERN stack:

- **MongoDB** for stored data
- **Express** for the HTTP API
- **React** for the user interface
- **Node.js** for the server

Socket.IO is used for real-time notifications and is supplementary to MERN.

## Project layout

```text
devcollab/
├── package.json
├── README.md
├── server/
│   ├── server.js
│   ├── package.json
│   ├── .env.example
│   └── package-lock.json
└── client/
    ├── index.html
    ├── package.json
    ├── package-lock.json
    └── src/App.jsx
```

## Run locally

Requirements: Node.js 20.19+ and MongoDB.

1. Start MongoDB.
2. In `server/`, copy `.env.example` to `.env` and update values if needed.
3. Install dependencies and start both parts:

```bash
cd devcollab
npm run install:all
npm run server
```

In another terminal:

```bash
cd devcollab
npm run client
```

Open `http://localhost:5173`. The API runs at `http://localhost:5000`.

### Environment variables (`server/.env`)

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `MONGO_URI` | yes | `mongodb://127.0.0.1:27017/devcollab` | MongoDB connection string |
| `JWT_SECRET` | yes | insecure dev value | Secret used to sign login tokens |
| `PORT` | no | `5000` | API port |
| `CLIENT_URL` | no | `http://localhost:5173` | Client address allowed by CORS (comma-separated) |

### Check the backend

- `http://localhost:5000/api/health` should return `{"ok":true,"db":"connected"}`.
- With the server running, run the API smoke test in another terminal:

```bash
npm run smoke
```

If startup fails with `MongoDB connection failed`, make sure MongoDB is running and `MONGO_URI` is correct.

## Main features

- JWT registration and login
- Project creation and team roles
- Task board with status, priority, assignee, and due date
- Code snippets and project discussion
- Dashboard and notifications
- Real-time Socket.IO updates

## Basic workflow

1. Register and sign in.
2. Create a project.
3. Invite another registered user.
4. Add and assign tasks.
5. Share snippets and discussion messages.
