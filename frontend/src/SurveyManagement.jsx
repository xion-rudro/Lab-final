import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from './api.js';

function ErrorMessage({ children }) {
  return children ? <p className="notice error" role="alert">{children}</p> : null;
}

function Loading() {
  return <p className="muted" role="status">Loading...</p>;
}

function localDateTimeValue(value) {
  const date = value ? new Date(value) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function MySurveysPage() {
  const [surveys, setSurveys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function loadSurveys() {
    setError('');
    try {
      const result = await api('/surveys');
      setSurveys(result.surveys);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadSurveys(); }, []);

  async function deleteSurvey(survey) {
    if (!window.confirm('Delete "' + survey.title + '"? Surveys with responses cannot be deleted.')) return;
    setError('');
    setNotice('');
    try {
      await api('/surveys/' + survey.id, { method: 'DELETE' });
      setNotice('Survey deleted.');
      await loadSurveys();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section>
      <div className="page-heading management-heading">
        <div>
          <p className="eyebrow">Survey workspace</p>
          <h1>My surveys</h1>
          <p className="muted">Create, edit, publish, and close your surveys.</p>
        </div>
        <Link className="button" to="/surveys/new">Create survey</Link>
      </div>
      {notice && <p className="notice" role="status">{notice}</p>}
      <ErrorMessage>{error}</ErrorMessage>
      {loading ? <Loading /> : surveys.length ? (
        <div className="survey-list">
          {surveys.map((survey) => (
            <article className="survey-card" key={survey.id}>
              <div>
                <span className={'status-badge status-' + survey.status}>{survey.status}</span>
                <h2>{survey.title}</h2>
                <p>{survey.description}</p>
                <p className="muted">
                  {survey.questionCount} questions · Closes {new Date(survey.closesAt).toLocaleString()}
                </p>
              </div>
              <div className="card-actions">
                <Link className="button secondary" to={'/surveys/' + survey.id}>Details</Link>
                <Link className="button secondary" to={'/surveys/' + survey.id + '/manage'}>Edit</Link>
                <button className="button danger" type="button" onClick={() => deleteSurvey(survey)}>Delete</button>
              </div>
            </article>
          ))}
        </div>
      ) : <p className="notice">You haven't created a survey yet.</p>}
    </section>
  );
}

export function CreateSurveyPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [closesAt, setClosesAt] = useState(localDateTimeValue());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const result = await api('/surveys', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          closesAt: new Date(closesAt).toISOString()
        })
      });
      navigate('/surveys/' + result.survey.id + '/manage', {
        state: { message: 'Draft survey created. Add questions before publishing.' }
      });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="form-page">
      <Link className="back-link" to="/my-surveys">&lt;- My surveys</Link>
      <p className="eyebrow">New survey</p>
      <h1>Create a survey</h1>
      <ErrorMessage>{error}</ErrorMessage>
      <form className="question-list auth-form" onSubmit={submit}>
        <label className="field">
          <span>Survey title</span>
          <input required value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="field">
          <span>Description <small className="muted">(optional)</small></span>
          <textarea rows="3" value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="field">
          <span>Closing date and time</span>
          <input
            type="datetime-local"
            required
            min={localDateTimeValue(new Date(Date.now() + 60 * 1000))}
            value={closesAt}
            onChange={(event) => setClosesAt(event.target.value)}
          />
        </label>
        <button className="button" type="submit" disabled={saving}>
          {saving ? 'Creating...' : 'Create draft'}
        </button>
      </form>
    </section>
  );
}

function SurveyQuestionBuilder({ survey, onRefresh, onNotice }) {
  const [prompt, setPrompt] = useState('');
  const [type, setType] = useState('single_choice');
  const [optionsText, setOptionsText] = useState('Option 1\nOption 2');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function createQuestion(event) {
    event.preventDefault();
    setError('');
    const optionTexts = optionsText.split('\n').map((option) => option.trim()).filter(Boolean);
    setSaving(true);
    try {
      await api('/surveys/' + survey.id + '/questions', {
        method: 'POST',
        body: JSON.stringify({
          prompt,
          type,
          options: type === 'single_choice' ? optionTexts : undefined
        })
      });
      setPrompt('');
      setOptionsText('Option 1\nOption 2');
      await onRefresh();
      onNotice('Question added.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function reorder(question, direction) {
    const questions = [...survey.questions];
    const index = questions.findIndex((item) => item.id === question.id);
    const destination = index + direction;
    if (destination < 0 || destination >= questions.length) return;
    [questions[index], questions[destination]] = [questions[destination], questions[index]];
    try {
      await api('/surveys/' + survey.id + '/questions/reorder', {
        method: 'PUT',
        body: JSON.stringify({ questionIds: questions.map((item) => item.id) })
      });
      await onRefresh();
      onNotice('Question order updated.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  const canEdit = survey.questionEditingAllowed;
  return (
    <section className="question-builder">
      <div className="section-heading">
        <h2>Question builder</h2>
        {!canEdit && <span className="muted">Locked after the first response</span>}
      </div>
      {!canEdit ? (
        <p className="notice">Questions and options cannot be changed after a response is submitted.</p>
      ) : (
        <>
          <ErrorMessage>{error}</ErrorMessage>
          <form className="question-card auth-form" onSubmit={createQuestion}>
            <h3>Add a question</h3>
            <label className="field">
              <span>Question text</span>
              <input required value={prompt} onChange={(event) => setPrompt(event.target.value)} />
            </label>
            <label className="field">
              <span>Question type</span>
              <select value={type} onChange={(event) => setType(event.target.value)}>
                <option value="single_choice">Single choice</option>
                <option value="text">Text</option>
              </select>
            </label>
            {type === 'single_choice' && (
              <label className="field">
                <span>Options (2 to 5; one per line)</span>
                <textarea
                  rows="5"
                  required
                  value={optionsText}
                  onChange={(event) => setOptionsText(event.target.value)}
                />
              </label>
            )}
            <button className="button" type="submit" disabled={saving}>
              {saving ? 'Adding...' : 'Add question'}
            </button>
          </form>
        </>
      )}
      <div className="question-list">
        {survey.questions.map((question, index) => (
          <QuestionEditor
            key={question.id}
            question={question}
            locked={!canEdit}
            onRefresh={onRefresh}
            onNotice={onNotice}
            onMove={(direction) => reorder(question, direction)}
            isFirst={index === 0}
            isLast={index === survey.questions.length - 1}
          />
        ))}
        {!survey.questions.length && <p className="notice">Add at least one question to publish this survey.</p>}
      </div>
    </section>
  );
}

function QuestionEditor({ question, locked, onRefresh, onNotice, onMove, isFirst, isLast }) {
  const [prompt, setPrompt] = useState(question.prompt);
  const [type, setType] = useState(question.type);
  const [optionsText, setOptionsText] = useState(question.options.map((option) => option.text).join('\n'));
  const [newOption, setNewOption] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPrompt(question.prompt);
    setType(question.type);
    setOptionsText(question.options.map((option) => option.text).join('\n'));
  }, [question]);

  async function updateQuestion(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      const options = optionsText.split('\n').map((option) => option.trim()).filter(Boolean);
      await api('/questions/' + question.id, {
        method: 'PUT',
        body: JSON.stringify({
          prompt,
          ...(type !== question.type
            ? {
                type,
                ...(type === 'single_choice' ? { options } : {})
              }
            : {})
        })
      });
      await onRefresh();
      onNotice('Question updated.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteQuestion() {
    if (!window.confirm('Delete this question and its options?')) return;
    setError('');
    try {
      await api('/questions/' + question.id, { method: 'DELETE' });
      await onRefresh();
      onNotice('Question deleted.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function addOption(event) {
    event.preventDefault();
    setError('');
    try {
      await api('/questions/' + question.id + '/options', {
        method: 'POST',
        body: JSON.stringify({ text: newOption })
      });
      setNewOption('');
      await onRefresh();
      onNotice('Option added.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <article className="question-card">
      <div className="question-editor-heading">
        <span className="muted">Question {question.position} · {question.type === 'text' ? 'Text' : 'Single choice'}</span>
        {!locked && (
          <div className="move-actions">
            <button className="small-button" type="button" disabled={isFirst} onClick={() => onMove(-1)} aria-label="Move question up">↑</button>
            <button className="small-button" type="button" disabled={isLast} onClick={() => onMove(1)} aria-label="Move question down">↓</button>
          </div>
        )}
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      <form className="auth-form" onSubmit={updateQuestion}>
        <label className="field">
          <span>Question text</span>
          <input disabled={locked} required value={prompt} onChange={(event) => setPrompt(event.target.value)} />
        </label>
        {!locked && (
          <label className="field">
            <span>Question type</span>
            <select value={type} onChange={(event) => setType(event.target.value)}>
              <option value="single_choice">Single choice</option>
              <option value="text">Text</option>
            </select>
          </label>
        )}
        {!locked && type === 'single_choice' && question.type !== 'single_choice' && (
          <label className="field">
            <span>Options for the single-choice question (2 to 5; one per line)</span>
            <textarea
              rows="4"
              required
              value={optionsText}
              onChange={(event) => setOptionsText(event.target.value)}
            />
          </label>
        )}
        {!locked && (
          <div className="card-actions">
            <button className="button secondary" type="submit" disabled={saving}>
              {saving ? 'Saving...' : 'Save question'}
            </button>
            <button className="button danger" type="button" onClick={deleteQuestion}>Delete question</button>
          </div>
        )}
      </form>
      {question.type === 'single_choice' && type === 'single_choice' && (
        <div className="option-list">
          {question.options.map((option) => (
            <OptionEditor
              key={option.id}
              option={option}
              locked={locked}
              onRefresh={onRefresh}
              onNotice={onNotice}
            />
          ))}
          {!locked && question.options.length < 5 && (
            <form className="add-option" onSubmit={addOption}>
              <input
                aria-label="New option text"
                required
                value={newOption}
                onChange={(event) => setNewOption(event.target.value)}
                placeholder="Add an option"
              />
              <button className="button secondary" type="submit">Add option</button>
            </form>
          )}
        </div>
      )}
    </article>
  );
}

function OptionEditor({ option, locked, onRefresh, onNotice }) {
  const [text, setText] = useState(option.text);
  const [error, setError] = useState('');
  useEffect(() => { setText(option.text); }, [option.text]);

  async function save(event) {
    event.preventDefault();
    setError('');
    try {
      await api('/options/' + option.id, {
        method: 'PUT',
        body: JSON.stringify({ text })
      });
      await onRefresh();
      onNotice('Option updated.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function remove() {
    setError('');
    try {
      await api('/options/' + option.id, { method: 'DELETE' });
      await onRefresh();
      onNotice('Option deleted.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <div className="option-row-wrap">
      <form className="add-option" onSubmit={save}>
        <input disabled={locked} required aria-label="Option text" value={text} onChange={(event) => setText(event.target.value)} />
        {!locked && (
          <>
            <button className="small-button" type="submit" aria-label="Save option">Save</button>
            <button className="small-button danger-text" type="button" onClick={remove} aria-label="Delete option">Remove</button>
          </>
        )}
      </form>
      <ErrorMessage>{error}</ErrorMessage>
    </div>
  );
}

export function ManageSurveyPage() {
  const { surveyId } = useParams();
  const [survey, setSurvey] = useState(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [closesAt, setClosesAt] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();

  async function loadSurvey() {
    const result = await api('/surveys/' + surveyId);
    if (!result.isOwner) throw new Error('Only the survey owner can edit this survey.');
    setSurvey(result.survey);
    setTitle(result.survey.title);
    setDescription(result.survey.description);
    setClosesAt(localDateTimeValue(result.survey.closesAt));
  }

  useEffect(() => {
    let active = true;
    api('/surveys/' + surveyId)
      .then((result) => {
        if (!result.isOwner) throw new Error('Only the survey owner can edit this survey.');
        if (!active) return;
        setSurvey(result.survey);
        setTitle(result.survey.title);
        setDescription(result.survey.description);
        setClosesAt(localDateTimeValue(result.survey.closesAt));
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [surveyId]);

  async function saveSurvey(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const result = await api('/surveys/' + surveyId, {
        method: 'PUT',
        body: JSON.stringify({
          title,
          description,
          ...(survey.status === 'closed' ? {} : { closesAt: new Date(closesAt).toISOString() })
        })
      });
      setSurvey(result.survey);
      setNotice('Survey details saved.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (!window.confirm('Publish this survey? Authenticated users will be able to respond.')) return;
    setError('');
    setNotice('');
    try {
      const result = await api('/surveys/' + surveyId + '/publish', { method: 'POST' });
      setSurvey(result.survey);
      setNotice('Survey published.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function close() {
    if (!window.confirm('Close this survey? It will stop accepting responses.')) return;
    setError('');
    setNotice('');
    try {
      const result = await api('/surveys/' + surveyId + '/close', { method: 'POST' });
      setSurvey(result.survey);
      setNotice('Survey closed.');
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function refreshSurvey() {
    await loadSurvey();
  }

  if (loading) return <Loading />;
  if (!survey) {
    return <section><ErrorMessage>{error}</ErrorMessage><Link to="/my-surveys">Back to my surveys</Link></section>;
  }

  return (
    <section className="form-page">
      <Link className="back-link" to="/my-surveys">&lt;- My surveys</Link>
      <p className="eyebrow">Edit survey</p>
      <h1>{survey.title}</h1>
      <span className={'status-badge status-' + survey.status}>{survey.status}</span>
      {notice && <p className="notice" role="status">{notice}</p>}
      <ErrorMessage>{error}</ErrorMessage>
      <form className="question-card auth-form" onSubmit={saveSurvey}>
        <h2>Survey details</h2>
        <label className="field">
          <span>Title</span>
          <input required value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="field">
          <span>Description</span>
          <textarea rows="3" required value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="field">
          <span>Closing date and time</span>
          <input
            type="datetime-local"
            disabled={survey.status === 'closed'}
            min={localDateTimeValue(new Date(Date.now() + 60 * 1000))}
            required={survey.status !== 'closed'}
            value={closesAt}
            onChange={(event) => setClosesAt(event.target.value)}
          />
        </label>
        <button className="button secondary" type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Save details'}
        </button>
      </form>
      <div className="survey-actions">
        <Link className="button secondary" to={'/surveys/' + survey.id}>View details</Link>
        {survey.status === 'draft' && (
          <button className="button" type="button" onClick={publish}>Publish survey</button>
        )}
        {survey.status === 'published' && (
          <button className="button danger" type="button" onClick={close}>Close survey</button>
        )}
        {survey.status === 'closed' && <p className="muted">This survey is closed and cannot be reopened.</p>}
      </div>
      <SurveyQuestionBuilder survey={survey} onRefresh={refreshSurvey} onNotice={setNotice} />
      <button className="text-button" type="button" onClick={() => navigate('/my-surveys')}>Back to my surveys</button>
    </section>
  );
}

export function SurveyDetailsPage() {
  const { surveyId } = useParams();
  const [survey, setSurvey] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api('/surveys/' + surveyId)
      .then((result) => {
        if (!active) return;
        setSurvey(result.survey);
        setIsOwner(result.isOwner);
      })
      .catch((requestError) => { if (active) setError(requestError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [surveyId]);

  if (loading) return <Loading />;
  if (!survey) return <section><ErrorMessage>{error}</ErrorMessage><Link to="/my-surveys">Back to surveys</Link></section>;

  return (
    <section>
      <Link className="back-link" to={isOwner ? '/my-surveys' : '/'}>&lt;- Back to surveys</Link>
      <p className="eyebrow">Survey details</p>
      <h1>{survey.title}</h1>
      <span className={'status-badge status-' + survey.status}>{survey.status}</span>
      <p className="muted">{survey.description}</p>
      <p className="muted">Closes {new Date(survey.closesAt).toLocaleString()}</p>
      {isOwner && <Link className="button secondary" to={'/surveys/' + survey.id + '/manage'}>Edit survey</Link>}
      <div className="question-list">
        {survey.questions.map((question) => (
          <article className="question-card" key={question.id}>
            <h2>{question.position}. {question.prompt}</h2>
            {question.type === 'single_choice' ? (
              <ul>{question.options.map((option) => <li key={option.id}>{option.text}</li>)}</ul>
            ) : <p className="muted">Text answer</p>}
          </article>
        ))}
        {!survey.questions.length && <p className="notice">This survey has no questions.</p>}
      </div>
    </section>
  );
}
