import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from './api.js';
import { useAuth } from './AuthContext.jsx';
import {
  CreateSurveyPage,
  ManageSurveyPage,
  MySurveysPage,
  SurveyDetailsPage
} from './SurveyManagement.jsx';

function ErrorMessage({ children }) {
  return children ? <p className="notice error" role="alert">{children}</p> : null;
}

function Loading() {
  return <p className="muted" role="status">Loading...</p>;
}

function ProtectedRoute() {
  const { user, loading, sessionExpired } = useAuth();
  const location = useLocation();

  if (loading) return <Loading />;
  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{
          from: location,
          ...(sessionExpired ? { message: 'Your session expired. Please log in again.' } : {})
        }}
      />
    );
  }
  return <Outlet />;
}

function AuthenticationPage({ register = false }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(location.state && location.state.message || '');

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      if (register) {
        await api('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ name, email, password })
        });
        navigate('/login', {
          replace: true,
          state: { message: 'Your account is ready. Log in to continue.' }
        });
        return;
      }

      const result = await api('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      login(result.token, result.user);
      navigate(location.state && location.state.from ? location.state.from : '/', { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="auth-page">
      <p className="eyebrow">{register ? 'Join the community' : 'Welcome back'}</p>
      <h1>{register ? 'Create your account' : 'Log in'}</h1>
      {notice && <p className="notice" role="status">{notice}</p>}
      <ErrorMessage>{error}</ErrorMessage>
      <form className="question-list auth-form" onSubmit={submit}>
        {register && (
          <label className="field">
            <span>Name</span>
            <input autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            minLength={register ? 8 : undefined}
            pattern={register ? '(?=.*\\d).{8,}' : undefined}
            title={register ? 'At least 8 characters and one number.' : undefined}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          {register && <small className="muted">At least 8 characters and one number.</small>}
        </label>
        <button className="button" type="submit" disabled={saving}>
          {saving ? 'Please wait...' : register ? 'Create account' : 'Log in'}
        </button>
      </form>
      <p>
        {register ? 'Already registered? ' : 'Need an account? '}
        <Link to={register ? '/login' : '/register'}>{register ? 'Log in' : 'Sign up'}</Link>
      </p>
    </section>
  );
}

function ProfilePage() {
  const { user, setUser, logout } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(user.name);
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [profileError, setProfileError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [notice, setNotice] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  async function updateProfile(event) {
    event.preventDefault();
    setProfileError('');
    setNotice('');
    setSavingProfile(true);
    try {
      const result = await api('/users/profile', {
        method: 'PUT',
        body: JSON.stringify({ name })
      });
      setUser(result.user);
      setName(result.user.name);
      setNotice('Your profile was updated.');
    } catch (requestError) {
      setProfileError(requestError.message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    setPasswordError('');
    setNotice('');
    setSavingPassword(true);
    try {
      const result = await api('/users/change-password', {
        method: 'PUT',
        body: JSON.stringify({ oldPassword, newPassword })
      });
      logout();
      navigate('/login', { replace: true, state: { message: result.message } });
    } catch (requestError) {
      setPasswordError(requestError.message);
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <section className="profile-page">
      <p className="eyebrow">Account settings</p>
      <h1>Your profile</h1>
      {notice && <p className="notice" role="status">{notice}</p>}
      <article className="question-card">
        <h2>Profile information</h2>
        <p><strong>Email:</strong> {user.email}</p>
        <form className="auth-form" onSubmit={updateProfile}>
          <label className="field">
            <span>Name</span>
            <input required value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <ErrorMessage>{profileError}</ErrorMessage>
          <button className="button" type="submit" disabled={savingProfile}>
            {savingProfile ? 'Saving...' : 'Save name'}
          </button>
        </form>
      </article>
      <article className="question-card">
        <h2>Change password</h2>
        <form className="auth-form" onSubmit={changePassword}>
          <label className="field">
            <span>Current password</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={oldPassword}
              onChange={(event) => setOldPassword(event.target.value)}
            />
          </label>
          <label className="field">
            <span>New password</span>
            <input
              type="password"
              autoComplete="new-password"
              minLength={8}
              pattern="(?=.*\\d).{8,}"
              title="At least 8 characters and one number."
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <small className="muted">At least 8 characters and one number. You will need to log in again.</small>
          </label>
          <ErrorMessage>{passwordError}</ErrorMessage>
          <button className="button" type="submit" disabled={savingPassword}>
            {savingPassword ? 'Changing...' : 'Change password'}
          </button>
        </form>
      </article>
    </section>
  );
}

function AvailableSurveys() {
  const [surveys, setSurveys] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api('/surveys/available')
      .then((data) => setSurveys(data.surveys))
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <section>
      <div className="page-heading">
        <div>
          <p className="eyebrow">Your voice matters</p>
          <h1>Available surveys</h1>
          <p className="muted">Choose an open survey to share your feedback.</p>
        </div>
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      {loading ? <Loading /> : (
        surveys.length ? (
          <div className="survey-list">
            {surveys.map((survey) => (
              <article className="survey-card" key={survey.id}>
                <div>
                  <h2>{survey.title}</h2>
                  <p>{survey.description}</p>
                  <p className="muted">Closes {new Date(survey.closesAt).toLocaleString()}</p>
                </div>
                {survey.responseId ? (
                  <Link className="button secondary" to={'/responses/' + survey.responseId}>
                    My response
                  </Link>
                ) : (
                  <Link className="button" to={'/surveys/' + survey.id + '/respond'}>
                    Respond
                  </Link>
                )}
              </article>
            ))}
          </div>
        ) : <p className="notice">There are no open surveys available right now.</p>
      )}
    </section>
  );
}

function SurveyForm({ editing = false, surveyId: surveyIdProp }) {
  const params = useParams();
  const surveyId = surveyIdProp || params.surveyId;
  const responseId = params.responseId;
  const navigate = useNavigate();
  const [survey, setSurvey] = useState(null);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editExpiresAt, setEditExpiresAt] = useState(null);
  const [editRemaining, setEditRemaining] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        let previousResponse;
        if (editing) {
          const result = await api('/responses/' + responseId);
          previousResponse = result.response;
          const expiresAt = new Date(previousResponse.submittedAt).getTime() + 120000;
          setEditExpiresAt(expiresAt);
          setEditRemaining(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
        }
        const result = await api('/surveys/' + surveyId + '/respond');
        if (!active) return;
        setSurvey(result.survey);
        if (previousResponse) {
          const existingAnswers = {};
          for (const answer of previousResponse.answers) {
            existingAnswers[answer.questionId] = {
              optionId: answer.optionId || '',
              text: answer.text || ''
            };
          }
          setAnswers(existingAnswers);
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [editing, responseId, surveyId]);

  useEffect(() => {
    if (!editing || !editExpiresAt) return undefined;
    const updateRemaining = () => {
      setEditRemaining(Math.max(0, Math.ceil((editExpiresAt - Date.now()) / 1000)));
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [editing, editExpiresAt]);

  const answerPayload = useMemo(() => {
    if (!survey) return [];
    return survey.questions.map((question) => {
      const value = answers[question.id] || {};
      return question.type === 'single_choice'
        ? { questionId: question.id, optionId: value.optionId || '' }
        : { questionId: question.id, text: value.text || '' };
    });
  }, [answers, survey]);

  function setAnswer(questionId, field, value) {
    setAnswers((current) => ({
      ...current,
      [questionId]: { ...current[questionId], [field]: value }
    }));
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const result = editing
        ? await api('/responses/' + responseId, {
            method: 'PUT',
            body: JSON.stringify({ answers: answerPayload })
          })
        : await api('/surveys/' + surveyId + '/responses', {
            method: 'POST',
            body: JSON.stringify({ answers: answerPayload })
          });
      navigate('/responses/' + (result.response.id || responseId));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <Loading />;
  if (!survey) {
    return (
      <section>
        <ErrorMessage>{error}</ErrorMessage>
        <Link to="/">Back to available surveys</Link>
      </section>
    );
  }

  return (
    <section className="form-page">
      <Link className="back-link" to="/">&lt;- Available surveys</Link>
      <p className="eyebrow">{editing ? 'Edit response' : 'Survey response'}</p>
      <h1>{survey.title}</h1>
      <p className="muted">{survey.description}</p>
      {editing && editRemaining > 0 && (
        <p className="notice">
          Editing time remaining: {Math.floor(editRemaining / 60)}:{String(editRemaining % 60).padStart(2, '0')}.
        </p>
      )}
      {editing && editRemaining === 0 && (
        <p className="notice error" role="status">Editing is locked because the two-minute window has ended.</p>
      )}
      <ErrorMessage>{error}</ErrorMessage>
      <form className="question-list" onSubmit={submit}>
        {survey.questions.map((question) => (
          <fieldset className="question-card" key={question.id}>
            <legend>{question.prompt}</legend>
            {question.type === 'single_choice' ? question.options.map((option, index) => (
              <label className="choice" key={option.id}>
                <input
                  type="radio"
                  name={question.id}
                  value={option.id}
                  required={index === 0}
                  checked={(answers[question.id] || {}).optionId === option.id}
                  onChange={() => setAnswer(question.id, 'optionId', option.id)}
                />
                <span>{option.text}</span>
              </label>
            )) : (
              <textarea
                rows="4"
                value={(answers[question.id] || {}).text || ''}
                onChange={(event) => setAnswer(question.id, 'text', event.target.value)}
                placeholder="Write your answer (optional)"
              />
            )}
          </fieldset>
        ))}
        <button className="button" type="submit" disabled={saving || (editing && editRemaining === 0)}>
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Submit response'}
        </button>
      </form>
    </section>
  );
}

function ResponseDetails() {
  const { responseId } = useParams();
  const [response, setResponse] = useState(null);
  const [error, setError] = useState('');
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    let active = true;
    api('/responses/' + responseId)
      .then(({ response: data }) => {
        if (active) setResponse(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => { active = false; };
  }, [responseId]);

  useEffect(() => {
    if (!response) return undefined;
    const updateRemaining = () => {
      const end = new Date(response.submittedAt).getTime() + 120000;
      setRemaining(Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [response]);

  const canEdit = Boolean(response && response.canEdit && remaining > 0);

  if (!response) {
    return (
      <section>
        {error ? <ErrorMessage>{error}</ErrorMessage> : <Loading />}
        <Link to="/">Back to available surveys</Link>
      </section>
    );
  }

  return (
    <section>
      <p className="eyebrow">Response saved</p>
      <h1>My response</h1>
      <p className="muted">{response.surveyTitle} - Submitted {new Date(response.submittedAt).toLocaleString()}</p>
      <div className="question-list">
        {response.answers.map((answer) => (
          <article className="question-card" key={answer.questionId}>
            <h2>{answer.prompt}</h2>
            <p>{answer.optionText || answer.text || 'No written answer'}</p>
          </article>
        ))}
      </div>
      {canEdit ? (
        <div className="edit-action">
          <p className="notice">Editing available for {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}.</p>
          <Link className="button" to={'/responses/' + response.id + '/edit'}>Edit response</Link>
        </div>
      ) : (
        <p className="notice">Editing is locked because the two-minute window has ended or the survey is closed.</p>
      )}
      <p><Link to="/">Return to available surveys</Link></p>
    </section>
  );
}

export default function App() {
  const { user, logout, loading } = useAuth();
  const navigate = useNavigate();

  function signOut() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <main className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">Survey Builder</Link>
        <nav className="site-nav">
          {user ? (
            <>
              <Link to="/">Available surveys</Link>
              <Link to="/my-surveys">My surveys</Link>
              <Link to="/surveys/new">Create survey</Link>
              <Link to="/profile">Profile</Link>
              <button className="text-button" type="button" onClick={signOut}>Log out</button>
            </>
          ) : !loading && (
            <>
              <Link to="/login">Log in</Link>
              <Link to="/register">Sign up</Link>
            </>
          )}
        </nav>
      </header>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <AuthenticationPage />} />
        <Route path="/register" element={user ? <Navigate to="/" replace /> : <AuthenticationPage register />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<AvailableSurveys />} />
          <Route path="/surveys/:surveyId/respond" element={<SurveyForm />} />
          <Route path="/responses/:responseId" element={<ResponseDetails />} />
          <Route path="/responses/:responseId/edit" element={<EditResponseRoute />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/my-surveys" element={<MySurveysPage />} />
          <Route path="/surveys/new" element={<CreateSurveyPage />} />
          <Route path="/surveys/:surveyId/manage" element={<ManageSurveyPage />} />
          <Route path="/surveys/:surveyId" element={<SurveyDetailsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
  );
}

function EditResponseRoute() {
  const { responseId } = useParams();
  const [surveyId, setSurveyId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api('/responses/' + responseId)
      .then(({ response }) => {
        if (active) {
          if (!response.canEdit) {
            setError('Editing is locked because the two-minute window has ended or the survey is closed.');
          } else {
            setSurveyId(response.surveyId);
          }
        }
      })
      .catch((requestError) => {
        if (active) setError(requestError.message);
      });
    return () => { active = false; };
  }, [responseId]);

  if (error) {
    return (
      <section>
        <ErrorMessage>{error}</ErrorMessage>
        <Link to={'/responses/' + responseId}>View my response</Link>
      </section>
    );
  }
  if (!surveyId) return <Loading />;
  return <SurveyForm editing />;
}
