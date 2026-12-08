import React, { useEffect, useState } from 'react'
import { ClipboardList, Download, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { db } from '../db/db'
import type { Batch } from '../types'

type QuestionDraft = { prompt: string; options: string[]; correctOption: number }
type Summary = { id: string; title: string; deadline: string; assignedAt: string; batchName: string; village: string; recipients: number; submitted: number }
const freshQuestion = (): QuestionDraft => ({ prompt: '', options: ['', ''], correctOption: 0 })

export const AssignmentsPage: React.FC = () => {
  const { user, session, isOnline } = useAuth()
  const [batches, setBatches] = useState<Batch[]>([])
  const [items, setItems] = useState<Summary[]>([])
  const [title, setTitle] = useState('')
  const [batchId, setBatchId] = useState('')
  const [deadline, setDeadline] = useState('')
  const [questions, setQuestions] = useState<QuestionDraft[]>([freshQuestion()])
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const headers: Record<string, string> = session?.token ? { Authorization: `Bearer ${session.token}` } : {}

  const load = async () => {
    const cached = await db.batches.filter(batch => !batch.deleted).toArray()
    const available = user?.role === 'admin' ? cached : cached.filter(batch => batch.village === user?.assignedVillage)
    setBatches(available)
    if (!batchId && available.length) setBatchId(available[0].id)
    if (isOnline) {
      try {
        const response = await fetch('/api/assignments', { headers })
        if (response.ok) setItems((await response.json()).assignments)
      } catch { /* locally cached batch list remains available */ }
    }
  }
  useEffect(() => { void load() }, [isOnline, session?.token, user?.id])

  const updateQuestion = (index: number, value: QuestionDraft) => setQuestions(current => current.map((q, i) => i === index ? value : q))
  const assign = async () => {
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/assignments', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, batchId, deadline, questions })
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.detail || 'Could not assign this quiz.')
      setNotice(`Assignment confirmed for ${data.assignedCount} learner(s).`)
      setTitle(''); setQuestions([freshQuestion()]); setConfirming(false)
      await load()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not assign this quiz.') }
    finally { setBusy(false) }
  }
  const exportCsv = async (id: string) => {
    try {
      const response = await fetch(`/api/assignments/${id}/export.csv`, { headers })
      if (!response.ok) throw new Error('Could not export the assignment results.')
      const url = URL.createObjectURL(await response.blob())
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `assignment-${id}.csv`; anchor.click(); URL.revokeObjectURL(url)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Export failed.') }
  }

  return <div className="mx-auto max-w-5xl space-y-6">
    <header className="flex items-center gap-3"><ClipboardList className="h-8 w-8 text-teal-700" /><div><h1 className="text-2xl font-extrabold">Assignments</h1><p className="text-slate-600">Create a multiple-choice quiz for a batch and review its results.</p></div></header>
    {!isOnline && <p className="rounded-xl bg-amber-100 p-3 font-semibold text-amber-950">Connect to the internet to create and assign quizzes. Drafting and publishing offline are not available yet.</p>}
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">{error}</p>}{notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">{notice}</p>}
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-xl font-bold">Create assignment</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="space-y-1 font-semibold">Title<input value={title} onChange={e => setTitle(e.target.value)} maxLength={160} className="w-full rounded-lg border p-2" placeholder="e.g. Everyday words" /></label>
        <label className="space-y-1 font-semibold">Batch<select value={batchId} onChange={e => setBatchId(e.target.value)} className="w-full rounded-lg border p-2"><option value="">Select batch</option>{batches.map(batch => <option key={batch.id} value={batch.id}>{batch.name} — {batch.village}</option>)}</select></label>
        <label className="space-y-1 font-semibold">Deadline<input type="date" value={deadline} onChange={e => setDeadline(e.target.value)} min={new Date().toISOString().slice(0, 10)} className="w-full rounded-lg border p-2" /></label>
      </div>
      {questions.map((question, index) => <article key={index} className="space-y-3 rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between"><h3 className="font-bold">Question {index + 1}</h3>{questions.length > 1 && <button type="button" onClick={() => setQuestions(qs => qs.filter((_, i) => i !== index))} aria-label="Remove question" className="text-rose-700"><Trash2 className="h-5 w-5" /></button>}</div>
        <label className="block space-y-1 font-semibold">Question<input value={question.prompt} onChange={e => updateQuestion(index, { ...question, prompt: e.target.value })} className="w-full rounded-lg border p-2" /></label>
        <div className="grid gap-2 sm:grid-cols-2">{question.options.map((option, optionIndex) => <label key={optionIndex} className="flex items-center gap-2"><input type="radio" name={`correct-${index}`} checked={question.correctOption === optionIndex} onChange={() => updateQuestion(index, { ...question, correctOption: optionIndex })} aria-label={`Mark option ${optionIndex + 1} correct`} /><input value={option} onChange={e => { const options = [...question.options]; options[optionIndex] = e.target.value; updateQuestion(index, { ...question, options }) }} className="w-full rounded-lg border p-2" placeholder={`Option ${optionIndex + 1}`} /></label>)}</div>
        {question.options.length < 6 && <button type="button" onClick={() => updateQuestion(index, { ...question, options: [...question.options, ''] })} className="text-sm font-bold text-teal-800">+ Add option</button>}
      </article>)}
      <div className="flex flex-wrap gap-3"><button type="button" onClick={() => setQuestions(qs => [...qs, freshQuestion()])} className="inline-flex items-center gap-2 rounded-lg border px-4 py-2 font-bold"><Plus className="h-4 w-4" />Add question</button><button type="button" disabled={!isOnline || !title.trim() || !batchId || !deadline || questions.some(q => !q.prompt.trim() || q.options.some(o => !o.trim()))} onClick={() => setConfirming(true)} className="rounded-lg bg-teal-800 px-5 py-2 font-bold text-white disabled:opacity-50">Review assignment</button></div>
    </section>
    {confirming && <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4"><section className="w-full max-w-lg space-y-4 rounded-2xl bg-white p-6 shadow-xl"><h2 className="text-xl font-extrabold">Confirm and assign?</h2><p><strong>{title}</strong> will be assigned to active learners in <strong>{batches.find(b => b.id === batchId)?.name}</strong>, with a deadline of <strong>{deadline}</strong>. There are {questions.length} question(s). Correct answers will be used to calculate scores.</p><div className="flex justify-end gap-2"><button onClick={() => setConfirming(false)} className="rounded-lg border px-4 py-2 font-semibold">Go back</button><button disabled={busy} onClick={() => void assign()} className="rounded-lg bg-teal-800 px-4 py-2 font-bold text-white">{busy ? 'Assigning…' : 'Confirm and assign'}</button></div></section></div>}
    <section className="rounded-2xl border border-slate-200 bg-white p-5"><h2 className="mb-3 text-xl font-bold">Assigned quizzes and results</h2>{items.length ? <div className="space-y-3">{items.map(item => <article key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-4"><div><h3 className="font-bold">{item.title}</h3><p className="text-sm text-slate-600">{item.batchName} · {item.village} · {item.submitted}/{item.recipients} submitted · Deadline {new Date(item.deadline).toLocaleDateString()}</p></div><button onClick={() => void exportCsv(item.id)} className="inline-flex items-center gap-2 rounded-lg border bg-white px-3 py-2 font-bold"><Download className="h-4 w-4" />Export CSV</button></article>)}</div> : <p className="text-slate-600">No online assignment results available.</p>}</section>
  </div>
}
