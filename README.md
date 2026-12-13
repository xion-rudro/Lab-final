# Online Survey Builder

The backend and frontend in this workspace implement account authentication/profile management and survey response submission/editing using the existing Mongoose models.

## Run locally

1. Copy `backend/.env.example` to `backend/.env` and set `MONGODB_URI` and a long random `JWT_SECRET`.
2. In `backend/`, run `npm install` and then `npm start`.
3. In `frontend/`, run `npm install` and then `npm run dev`.

The Vite development server proxies `/api` requests to `http://localhost:3001`.

## Authentication

- `POST /api/auth/register` with `{ name, email, password }`
- `POST /api/auth/login` with `{ email, password }`
- `GET /api/auth/me`
- `PUT /api/users/profile` with `{ name }`
- `PUT /api/users/change-password` with `{ oldPassword, newPassword }`

Registration requires an email and a password of at least eight characters with one number. Successful login returns a 30-minute JWT; protected API requests must send it as `Authorization: Bearer <token>`. Password changes invalidate existing tokens and require a fresh login. Password hashes are only used by the backend and are not included in user API responses.

The authentication middleware loads the MongoDB user into `req.user`, preserving the existing response API interface. The frontend stores the JWT in local storage and sends it automatically.

## Survey and question management

- `POST /api/surveys` creates a draft owned by the authenticated user.
- `GET /api/surveys` lists the authenticated user's surveys; `GET /api/surveys/:surveyId` returns owner details or a published/closed survey.
- `PUT /api/surveys/:surveyId` updates title, description, or future closing time; `DELETE /api/surveys/:surveyId` deletes only response-free, non-seed surveys.
- `POST /api/surveys/:surveyId/questions` adds a `single_choice` question with 2–5 option strings or a `text` question with no options.
- `PUT`/`DELETE /api/questions/:questionId` edits or removes questions; `POST /api/questions/:questionId/options`, `PUT`/`DELETE /api/options/:optionId` manage choices.
- `PUT /api/surveys/:surveyId/questions/reorder` accepts `{ questionIds: [...] }` containing every question exactly once.
- `POST /api/surveys/:surveyId/publish` validates and publishes a draft; `POST /api/surveys/:surveyId/close` manually closes a published survey.

The backend rejects question/option changes once any response exists, and all management endpoints enforce ownership. Published surveys are visible to authenticated respondents; expired published surveys are closed on API access and by a background check in the server process.

## Response features

- `GET /api/surveys/available`
- `GET /api/surveys/:surveyId/respond`
- `POST /api/surveys/:surveyId/responses`
- `GET /api/surveys/:surveyId/my-response`
- `GET /api/responses/:responseId`
- `PUT /api/responses/:responseId`

Submission payloads use `answers: [{ questionId, optionId }]` for single-choice answers and `answers: [{ questionId, text }]` for text answers. Text answers are optional. The existing schema stores timestamps in `submittedAt` and text in `text`; no shared model or seed data is replaced.

The backend calculates the edit deadline from the original `submittedAt` on every update. The frontend countdown is informational and does not grant edit permission.
