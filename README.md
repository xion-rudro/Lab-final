# Online Survey Builder – Response Features

The backend and frontend in this workspace implement response submission and the two-minute edit window using the existing Mongoose models.

## Run locally

1. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI`.
2. In `backend/`, run `npm install` and then `npm start`.
3. In `frontend/`, run `npm install` and then `npm run dev`.

The Vite development server proxies `/api` requests to `http://localhost:3001`.

## Authentication integration

Response endpoints require an authenticated user in `req.user` (an object with `_id` or `id`, or a user ID string). No authentication or signup implementation is included. When mounting the API in an application with existing authentication, pass its middleware to `createApp({ authMiddleware })` so it populates `req.user`. Requests without `req.user` receive HTTP 401.

## Response endpoints

- `GET /api/surveys/available`
- `GET /api/surveys/:surveyId/respond`
- `POST /api/surveys/:surveyId/responses`
- `GET /api/surveys/:surveyId/my-response`
- `GET /api/responses/:responseId`
- `PUT /api/responses/:responseId`

Submission payloads use `answers: [{ questionId, optionId }]` for single-choice answers and `answers: [{ questionId, text }]` for text answers. Text answers are optional. The existing schema stores timestamps in `submittedAt` and text in `text`; no shared model or seed data is replaced.

The backend calculates the edit deadline from the original `submittedAt` on every update. The frontend countdown is informational and does not grant edit permission.
