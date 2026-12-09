import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';
import { api } from './api.js';

function ErrorMessage({ children }) {
  return children ? <p className="notice error" role="alert">{children}</p> : null;
}

function Loading() {
  return <p className="muted" role="status">Loading...</p>;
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
  return (
    <main className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">Survey Builder</Link>
        <nav><Link to="/">Available surveys</Link></nav>
      </header>
      <Routes>
        <Route path="/" element={<AvailableSurveys />} />
        <Route path="/surveys/:surveyId/respond" element={<SurveyForm />} />
        <Route path="/responses/:responseId" element={<ResponseDetails />} />
        <Route
          path="/responses/:responseId/edit"
          element={<EditResponseRoute />}
        />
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
