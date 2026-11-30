import Skeleton from '../../components/ui/Skeleton.jsx'
import Icon from '../../components/ui/Icon.jsx'
import { useEffect, useState } from 'react'
import { useAuth } from '../../context/useAuth.js'
import { formatCurrency, formatTransactionDate } from '../../lib/formatCurrency.js'
import { listCategories } from '../../services/categoryService.js'
import {
  createRecurringItem,
  deleteRecurringItem,
  listRecurringItems,
  recordRecurringOccurrence,
  updateRecurringItem,
} from '../../services/recurringService.js'
import { getProfile } from '../../services/profileService.js'

function today() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

const blankForm = () => ({
  type: 'expense',
  description: '',
  amount: '',
  categoryId: '',
  frequency: 'monthly',
  nextDueDate: today(),
  isActive: true,
})

export default function Recurring() {
  const { user } = useAuth()
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState([])
  const [currency, setCurrency] = useState('GHS')
  const [form, setForm] = useState(blankForm)
  const [editingId, setEditingId] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [workingId, setWorkingId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [rows, categoryRows, profile] = await Promise.all([
        listRecurringItems(user.id),
        listCategories(user.id),
        getProfile(user.id),
      ])
      setItems(rows)
      setCategories(categoryRows)
      setCurrency(profile.currency || 'GHS')
    } catch (loadError) {
      setError(loadError?.message || 'Could not load recurring reminders.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [user?.id])

  const categoriesForType = categories.filter((category) => category.type === form.type)

  function edit(item) {
    setEditingId(item.id)
    setForm({
      type: item.type,
      description: item.description,
      amount: String(item.amount),
      categoryId: item.category_id,
      frequency: item.frequency,
      nextDueDate: item.next_due_date,
      isActive: item.is_active,
    })
    setNotice('')
    document.getElementById('recurring-name')?.focus()
  }

  function reset() {
    setEditingId('')
    setForm(blankForm())
  }

  async function save(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice('')
    try {
      if (editingId) await updateRecurringItem(user.id, editingId, form)
      else await createRecurringItem(user.id, form)
      reset()
      setNotice(editingId ? 'Reminder updated.' : 'Reminder created.')
      await load()
    } catch (saveError) {
      setError(saveError?.message || 'Could not save this reminder.')
    } finally {
      setSaving(false)
    }
  }

  async function act(item, action) {
    setWorkingId(item.id)
    setError('')
    setNotice('')
    try {
      await recordRecurringOccurrence(user.id, item.id, action)
      setNotice(
        action === 'log'
          ? `${item.description} was logged as a transaction for today.`
          : `${item.description} was skipped. No transaction was added.`,
      )
      await load()
    } catch (actionError) {
      setError(actionError?.message || 'Could not update this reminder.')
    } finally {
      setWorkingId('')
    }
  }

  async function remove(item) {
    if (
      !window.confirm(
        `Delete the reminder for “${item.description}”? Logged transactions will remain.`,
      )
    )
      return
    setError('')
    setNotice('')
    try {
      await deleteRecurringItem(user.id, item.id)
      setItems((rows) => rows.filter((row) => row.id !== item.id))
      setNotice('Reminder deleted. Logged transactions were kept.')
    } catch (deleteError) {
      setError(deleteError?.message || 'Could not delete this reminder.')
    }
  }

  const activeItems = items.filter((item) => item.is_active)
  const pausedItems = items.filter((item) => !item.is_active)

  return (
    <section className="finance-page recurring-page">
      <div className="recurring-heading">
        <div>
          <p className="eyebrow">KEEP YOUR RECORDS CURRENT</p>
          <h1>Recurring reminders</h1>
          <p>
            Set a schedule for regular bills and income. SpendWise waits for your confirmation
            before recording each one.
          </p>
        </div>
        <button
          className="button button-primary"
          type="button"
          onClick={() => {
            reset()
            document.getElementById('recurring-name')?.focus()
          }}
        >
          <Icon name="plus" size={17} /> Add reminder
        </button>
      </div>
      {notice && (
        <p className="inline-notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <div className="inline-error" role="alert">
          <span>{error}</span>
        </div>
      )}
      <div className="recurring-layout">
        <section className="recurring-list-card">
          <div className="goal-list-heading">
            <div>
              <h2>Your schedule</h2>
              <p>
                {activeItems.length} active · {pausedItems.length} paused
              </p>
            </div>
          </div>
          {loading ? (
            <Skeleton label="Loading reminders…" />
          ) : items.length ? (
            <div className="recurring-list">
              {[...activeItems, ...pausedItems].map((item) => {
                const due = item.is_active && item.next_due_date <= today()
                return (
                  <article
                    className={'recurring-item' + (item.is_active ? '' : ' is-paused')}
                    key={item.id}
                  >
                    <div className="recurring-item-top">
                      <span
                        className={'dashboard-transaction-mark type-' + item.type}
                        aria-hidden="true"
                      >
                        <Icon
                          name={item.type === 'income' ? 'arrow-down-left' : 'arrow-up-right'}
                          size={19}
                        />
                      </span>
                      <div>
                        <h3>{item.description}</h3>
                        <p>
                          {item.category?.name || 'Category'} ·{' '}
                          {item.frequency === 'weekly' ? 'Every week' : 'Monthly'} ·{' '}
                          {formatCurrency(item.amount, currency)}
                        </p>
                      </div>
                      <span className={'recurring-status' + (due ? ' is-due' : '')}>
                        {!item.is_active
                          ? 'Paused'
                          : due
                            ? 'Due'
                            : `Next · ${formatTransactionDate(item.next_due_date)}`}
                      </span>
                    </div>
                    {due && (
                      <div className="recurring-confirm-actions">
                        <button
                          className="button button-primary"
                          type="button"
                          disabled={workingId === item.id}
                          onClick={() => act(item, 'log')}
                        >
                          {workingId === item.id ? 'Saving…' : 'Log today'}
                        </button>
                        <button
                          className="button button-outline"
                          type="button"
                          disabled={workingId === item.id}
                          onClick={() => act(item, 'skip')}
                        >
                          Skip this time
                        </button>
                      </div>
                    )}
                    <div className="goal-actions">
                      <button className="row-action" type="button" onClick={() => edit(item)}>
                        Edit
                      </button>
                      <button className="row-action" type="button" onClick={() => remove(item)}>
                        Delete
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="goal-empty">
              <span className="empty-state-icon" aria-hidden="true">
                ↻
              </span>
              <h3>No reminders yet</h3>
              <p>
                Add rent, a data plan, salary, or another regular item. It won’t be recorded until
                you confirm it.
              </p>
            </div>
          )}
        </section>

        <section className="recurring-form-card" aria-labelledby="recurring-form-title">
          <div className="goal-list-heading">
            <div>
              <h2 id="recurring-form-title">{editingId ? 'Edit reminder' : 'Create a reminder'}</h2>
              <p>Choose what to remind you about and when it’s next due.</p>
            </div>
          </div>
          <form className="recurring-form" onSubmit={save}>
            <label>
              <span>Name</span>
              <input
                id="recurring-name"
                required
                maxLength="160"
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({ ...current, description: event.target.value }))
                }
                placeholder="e.g. Rent or monthly salary"
              />
            </label>
            <label>
              <span>Type</span>
              <select
                value={form.type}
                onChange={(event) =>
                  setForm((current) => ({ ...current, type: event.target.value, categoryId: '' }))
                }
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
            </label>
            <label>
              <span>Amount</span>
              <input
                required
                min="0.01"
                max="9999999999.99"
                step="0.01"
                type="number"
                inputMode="decimal"
                value={form.amount}
                onChange={(event) =>
                  setForm((current) => ({ ...current, amount: event.target.value }))
                }
                placeholder="0.00"
              />
            </label>
            <label>
              <span>Category</span>
              <select
                required
                value={form.categoryId}
                onChange={(event) =>
                  setForm((current) => ({ ...current, categoryId: event.target.value }))
                }
              >
                <option value="">Choose a category</option>
                {categoriesForType.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Repeat</span>
              <select
                value={form.frequency}
                onChange={(event) =>
                  setForm((current) => ({ ...current, frequency: event.target.value }))
                }
              >
                <option value="monthly">Monthly</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
            <label>
              <span>Next due date</span>
              <input
                required
                type="date"
                value={form.nextDueDate}
                onChange={(event) =>
                  setForm((current) => ({ ...current, nextDueDate: event.target.value }))
                }
              />
            </label>
            {editingId && (
              <label className="recurring-active-field">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, isActive: event.target.checked }))
                  }
                />
                <span>Reminder is active</span>
              </label>
            )}
            <div className="goal-form-actions">
              <button
                className="button button-primary"
                type="submit"
                disabled={saving || categoriesForType.length === 0}
              >
                {saving ? 'Saving…' : editingId ? 'Save reminder' : 'Create reminder'}
              </button>
              {editingId && (
                <button className="button button-outline" type="button" onClick={reset}>
                  Cancel
                </button>
              )}
            </div>
            {categoriesForType.length === 0 && (
              <p className="form-hint">
                Create a matching {form.type} category first in Categories.
              </p>
            )}
          </form>
        </section>
      </div>
    </section>
  )
}
