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

## Test accounts

Use these accounts to test project roles and permissions. All passwords meet the application's minimum password length of six characters.

| Account | Name | Email | Password | Project role |
| --- | --- | --- | --- | --- |
| Owner | Maya Owner | maya.owner@example.com | OwnerPass123 | Owner |
| Admin | Alex Admin | alex.admin@example.com | AdminPass123 | Admin |
| Member | Sam Member | sam.member@example.com | MemberPass123 | Member |
| Viewer | Vera Viewer | vera.viewer@example.com | ViewerPass123 | Viewer |

Create the project with Maya Owner, then invite the other accounts from the project's **Team** tab. Use the project role of each account to verify the permissions below.

## Project roles and permissions

| Action | Viewer | Member | Admin | Owner |
| --- | --- | --- | --- | --- |
| View project, tasks, snippets, and discussion | Yes | Yes | Yes | Yes |
| Create and edit tasks | No | Yes | Yes | Yes |
| Share snippets | No | Yes | Yes | Yes |
| Post discussion messages | No | Yes | Yes | Yes |
| Add or remove team members | No | No | Yes | Yes |
| Change team member roles | No | No | Limited | Yes |
| Promote members to admin | No | No | No | Yes |
| Delete another user's tasks or snippets | No | No | Yes | Yes |
| Delete the project | No | No | No | Yes |

Role notes:

- A project must have an owner.
- The owner cannot be removed or have its role changed.
- Multiple users can be admins.
- Admins can manage team members, but only the owner can add or promote users to admin.
- Members can create and edit tasks, share snippets, and post messages.
- Viewers can read project content but cannot post or edit project content.
- Members cannot assign tasks to admins or the owner.
- Admins and the owner can assign tasks to the owner.
