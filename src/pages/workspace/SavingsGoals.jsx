import Skeleton from '../../components/ui/Skeleton.jsx'
import Icon from '../../components/ui/Icon.jsx'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../context/useAuth.js'
import { formatCurrency } from '../../lib/formatCurrency.js'
import { getProfile } from '../../services/profileService.js'
import {
  createSavingsGoal,
  deleteSavingsGoal,
  listSavingsGoals,
  recordSavingsMovement,
  updateSavingsGoal,
} from '../../services/savingsGoalService.js'

const blankForm = { name: '', targetAmount: '', targetDate: '' }
function today() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

export default function SavingsGoals() {
  const { user } = useAuth()
  const [goals, setGoals] = useState([])
  const [currency, setCurrency] = useState('GHS')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(blankForm)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [movementGoalId, setMovementGoalId] = useState('')
  const [movementDirection, setMovementDirection] = useState('contribution')
  const [movementAmount, setMovementAmount] = useState('')
  const [movementDate, setMovementDate] = useState(today())
  const [movementNote, setMovementNote] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [rows, profile] = await Promise.all([listSavingsGoals(user.id), getProfile(user.id)])
      setGoals(rows)
      setCurrency(profile.currency || 'GHS')
    } catch (loadError) {
      setError(loadError?.message || 'Could not load your savings goals.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [user?.id])

  const totals = useMemo(
    () =>
      goals.reduce(
        (sum, goal) => ({
          saved: sum.saved + Number(goal.saved_amount),
          target: sum.target + Number(goal.target_amount),
        }),
        { saved: 0, target: 0 },
      ),
    [goals],
  )

  function edit(goal) {
    setEditingId(goal.id)
    setForm({
      name: goal.name,
      targetAmount: String(goal.target_amount),
      targetDate: goal.target_date || '',
    })
    setNotice('')
  }

  function reset() {
    setEditingId(null)
    setForm(blankForm)
  }

  async function submit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      if (editingId) await updateSavingsGoal(user.id, editingId, form)
      else await createSavingsGoal(user.id, form)
      reset()
      setNotice(editingId ? 'Savings goal updated.' : 'Savings goal created.')
      await load()
    } catch (saveError) {
      setError(saveError?.message || 'Could not save this goal.')
    } finally {
      setSaving(false)
    }
  }

  async function remove(goal) {
    if (!window.confirm(`Delete “${goal.name}”? This removes the goal and its transfer history.`))
      return
    setError('')
    setNotice('')
    try {
      await deleteSavingsGoal(user.id, goal.id)
      setGoals((rows) => rows.filter((row) => row.id !== goal.id))
      setMovementGoalId('')
      setNotice('Savings goal and its transfer history deleted.')
    } catch (deleteError) {
      setError(deleteError?.message || 'Could not delete this goal.')
    }
  }

  function openMovement(goal, direction = 'contribution') {
    setMovementGoalId(goal.id)
    setMovementDirection(direction)
    setMovementAmount('')
    setMovementDate(today())
    setMovementNote('')
    setError('')
    setNotice('')
  }

  async function submitMovement(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    const goal = goals.find((item) => item.id === movementGoalId)
    try {
      await recordSavingsMovement(user.id, {
        goalId: movementGoalId,
        direction: movementDirection,
        amount: movementAmount,
        movementDate,
        note: movementNote,
      })
      setMovementGoalId('')
      setMovementAmount('')
      setMovementNote('')
      setNotice(
        movementDirection === 'contribution'
          ? `Money moved into ${goal?.name || 'your goal'}.`
          : `Money moved out of ${goal?.name || 'your goal'}.`,
      )
      await load()
    } catch (movementError) {
      setError(movementError?.message || 'Could not record this transfer.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="finance-page goals-page">
      <div className="goals-heading">
        <div>
          <p className="eyebrow">MAKE ROOM FOR WHAT MATTERS</p>
          <h1>Savings goals</h1>
          <p>
            Record money moving into or out of a goal. Transfers update progress without counting as
            income or expense.
          </p>
        </div>
        <button
          className="button button-primary"
          type="button"
          onClick={() => {
            reset()
            document.getElementById('goal-form-name')?.focus()
          }}
        >
          <Icon name="plus" size={17} /> Add a goal
        </button>
      </div>
      {notice && (
        <p className="inline-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="goal-summary-grid">
        <article>
          <span>Total saved toward goals</span>
          <strong>{formatCurrency(totals.saved, currency)}</strong>
        </article>
        <article>
          <span>Combined target</span>
          <strong>{formatCurrency(totals.target, currency)}</strong>
        </article>
        <article>
          <span>Active goals</span>
          <strong>{goals.length}</strong>
        </article>
      </div>
      <div className="goals-layout">
        <section className="goal-list-card">
          <div className="goal-list-heading">
            <div>
              <h2>Your goals</h2>
              <p>The things you’re putting money aside for.</p>
            </div>
          </div>
          {loading ? (
            <Skeleton label="Loading savings goals…" />
          ) : goals.length ? (
            <div className="goal-list">
              {goals.map((goal) => {
                const saved = Number(goal.saved_amount)
                const target = Number(goal.target_amount)
                const ratio = target ? Math.min(saved / target, 1) : 0
                return (
                  <article className="goal-item" key={goal.id}>
                    <div className="goal-item-top">
                      <div>
                        <h3>{goal.name}</h3>
                        <p>
                          {goal.target_date
                            ? `Target date · ${new Date(`${goal.target_date}T12:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' })}`
                            : 'No target date set'}
                        </p>
                      </div>
                      <strong>{Math.round(ratio * 100)}%</strong>
                    </div>
                    <div
                      className="goal-progress"
                      role="progressbar"
                      aria-label={`${goal.name} progress`}
                      aria-valuenow={Math.round(ratio * 100)}
                      aria-valuemin="0"
                      aria-valuemax="100"
                    >
                      <span style={{ width: `${ratio * 100}%` }} />
                    </div>
                    <div className="goal-item-bottom">
                      <span>{formatCurrency(saved, currency)} saved</span>
                      <strong>{formatCurrency(Math.max(0, target - saved), currency)} to go</strong>
                      <span>Target {formatCurrency(target, currency)}</span>
                    </div>
                    <div className="goal-actions">
                      <button
                        className="row-action"
                        type="button"
                        onClick={() => openMovement(goal)}
                      >
                        Add money
                      </button>
                      <button
                        className="row-action"
                        type="button"
                        onClick={() => openMovement(goal, 'withdrawal')}
                      >
                        Withdraw
                      </button>
                      <button className="row-action" type="button" onClick={() => edit(goal)}>
                        Edit goal
                      </button>
                      <button className="row-action" type="button" onClick={() => remove(goal)}>
                        Delete
                      </button>
                    </div>
                    {movementGoalId === goal.id && (
                      <form className="savings-movement-form" onSubmit={submitMovement}>
                        <label>
                          <span>Transfer</span>
                          <select
                            value={movementDirection}
                            onChange={(event) => setMovementDirection(event.target.value)}
                          >
                            <option value="contribution">Into this goal</option>
                            <option value="withdrawal">Out of this goal</option>
                          </select>
                        </label>
                        <label>
                          <span>Amount</span>
                          <input
                            required
                            min="0.01"
                            step="0.01"
                            type="number"
                            inputMode="decimal"
                            value={movementAmount}
                            onChange={(event) => setMovementAmount(event.target.value)}
                            placeholder="0.00"
                          />
                        </label>
                        <label>
                          <span>Date</span>
                          <input
                            required
                            type="date"
                            value={movementDate}
                            onChange={(event) => setMovementDate(event.target.value)}
                          />
                        </label>
                        <label>
                          <span>
                            Note <small>Optional</small>
                          </span>
                          <input
                            maxLength="160"
                            value={movementNote}
                            onChange={(event) => setMovementNote(event.target.value)}
                            placeholder="e.g. payday transfer"
                          />
                        </label>
                        <div>
                          <button className="button button-primary" type="submit" disabled={saving}>
                            {saving ? 'Saving…' : 'Record transfer'}
                          </button>
                          <button
                            className="row-action"
                            type="button"
                            onClick={() => setMovementGoalId('')}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                    {goal.movements?.length > 0 && (
                      <div className="savings-movement-history">
                        <strong>Recent transfers</strong>
                        {goal.movements.slice(0, 3).map((movement) => (
                          <div key={movement.id}>
                            <span>
                              {movement.direction === 'contribution' ? 'Added' : 'Withdrew'}{' '}
                              {formatCurrency(movement.amount, currency)}
                              {movement.note ? ` · ${movement.note}` : ''}
                            </span>
                            <time>
                              {new Date(`${movement.movement_date}T12:00:00`).toLocaleDateString(
                                undefined,
                                { dateStyle: 'medium' },
                              )}
                            </time>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="goal-empty">
              <span className="empty-state-icon" aria-hidden="true">
                <Icon name="goals" size={23} />
              </span>
              <h3>Start with one goal</h3>
              <p>
                A trip, a safety cushion, a new laptop—give your next saving habit a clear target.
              </p>
            </div>
          )}
        </section>
        <section className="goal-form-card" aria-labelledby="goal-form-title">
          <div className="goal-list-heading">
            <div>
              <h2 id="goal-form-title">{editingId ? 'Update your goal' : 'Create a goal'}</h2>
              <p>Give your next milestone a name and a target.</p>
            </div>
          </div>
          <form className="goal-form" onSubmit={submit}>
            <label>
              <span>Goal name</span>
              <input
                id="goal-form-name"
                required
                maxLength="80"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="e.g. Emergency fund"
              />
            </label>
            <label>
              <span>Target amount</span>
              <input
                required
                min="0.01"
                step="0.01"
                type="number"
                value={form.targetAmount}
                onChange={(event) => setForm({ ...form, targetAmount: event.target.value })}
                placeholder="0.00"
              />
            </label>
            <label>
              <span>
                Target date <small>Optional</small>
              </span>
              <input
                type="date"
                value={form.targetDate}
                onChange={(event) => setForm({ ...form, targetDate: event.target.value })}
              />
            </label>
            <div className="goal-form-actions">
              <button className="button button-primary" type="submit" disabled={saving}>
                {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create goal'}
              </button>
              {editingId && (
                <button className="button button-outline" type="button" onClick={reset}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </section>
      </div>
    </section>
  )
}
