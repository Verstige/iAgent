import React, { useState } from 'react';
import {
  ClipboardCopy,
  Edit3,
  Mail,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { CARRIER_QUICKLINKS } from '../data/onboardingSteps';
import type { CarrierContact } from '../types';
import { uid } from '../utils/storage';
import { GlassCard } from './GlassUI';

export function CarrierContactsWidget({
  contacts,
  onSaveContacts,
  onToast,
}: {
  contacts: CarrierContact[];
  onSaveContacts: (next: CarrierContact[]) => Promise<void> | void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<CarrierContact | null>(null);
  const [isNew, setIsNew] = useState(false);

  const filtered = contacts.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.carrierName.toLowerCase().includes(q) ||
      c.contactName.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      c.email.toLowerCase().includes(q)
    );
  });

  const openNew = () => {
    setIsNew(true);
    setEditing({
      id: uid('cc'),
      carrierName: '',
      contactName: '',
      phone: '',
      email: '',
      notes: '',
    });
  };

  const openEdit = (contact: CarrierContact) => {
    setIsNew(false);
    setEditing({ ...contact });
  };

  const saveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.carrierName.trim()) return;
    const clean = {
      ...editing,
      carrierName: editing.carrierName.trim(),
      contactName: editing.contactName.trim(),
      phone: editing.phone.trim(),
      email: editing.email.trim(),
      notes: (editing.notes || '').trim(),
    };
    const next = isNew
      ? [clean, ...contacts]
      : contacts.map((c) => (c.id === clean.id ? clean : c));
    await onSaveContacts(next);
    setEditing(null);
    onToast(isNew ? 'Carrier Contact Saved' : 'Contact Updated', clean.carrierName, 'success');
  };

  const deleteContact = async (id: string) => {
    if (!window.confirm('Remove this carrier contact?')) return;
    await onSaveContacts(contacts.filter((c) => c.id !== id));
    onToast('Contact Removed', undefined, 'info');
  };

  const loadDefaults = async () => {
    const existingNames = new Set(contacts.map((c) => c.carrierName.toLowerCase()));
    const toAdd: CarrierContact[] = CARRIER_QUICKLINKS.filter(
      (q) => !existingNames.has(q.name.toLowerCase())
    ).map((q) => ({
      id: uid('cc'),
      carrierName: q.name,
      contactName: 'Agent Support',
      phone: q.phone,
      email: '',
      notes: 'Official carrier support line',
    }));
    if (toAdd.length === 0) {
      onToast('Already loaded', 'All official carrier support numbers are saved.', 'info');
      return;
    }
    await onSaveContacts([...contacts, ...toAdd]);
    onToast(`Added ${toAdd.length} Carriers`, 'Official support numbers saved.', 'success');
  };

  const copy = async (label: string, val: string) => {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      onToast(`Copied ${label}`, val, 'success');
    } catch {
      onToast(label, val, 'info');
    }
  };

  return (
    <>
      <GlassCard className="p-5 flex flex-col gap-3.5 h-full">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15.5px] font-bold flex items-center gap-2">
              <Phone className="w-4 h-4 text-[var(--accent)]" />
              Carrier Customer Service
            </h2>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              Save direct phone numbers, rep names &amp; emails for fast access.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {contacts.length < 3 ? (
              <button
                type="button"
                onClick={loadDefaults}
                className="glass-btn rounded-full px-3 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="Pre-load official carrier phone numbers from your Blueprint"
              >
                <Sparkles className="w-3 h-3 text-[var(--accent)]" /> Load 11
              </button>
            ) : null}
            <button
              type="button"
              onClick={openNew}
              className="primary-glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        </div>

        {contacts.length > 3 ? (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className="glass-input !py-1.5 !pl-8 !text-[12.5px]"
              placeholder="Search carrier, rep, phone, or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="glass-subtle rounded-2xl p-5 text-center flex flex-col items-center gap-2.5 my-auto">
            <p className="text-[12.5px] text-[var(--text-secondary)]">
              No carrier contacts saved yet. Add your own rep or load the 11 official support lines.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={loadDefaults}
                className="glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" /> Load Official Lines
              </button>
              <button
                type="button"
                onClick={openNew}
                className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Contact
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-2 max-h-[300px] overflow-y-auto pr-1">
            {filtered.map((c) => (
              <div
                key={c.id}
                className="glass-subtle rounded-2xl p-3 flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-bold truncate">{c.carrierName}</p>
                    {c.contactName ? (
                      <span className="text-[10.5px] text-[var(--text-muted)] truncate">
                        · {c.contactName}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
                    {c.phone ? (
                      <span className="inline-flex items-center gap-1">
                        <a
                          href={`tel:${c.phone}`}
                          className="font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3" /> {c.phone}
                        </a>
                        <button
                          type="button"
                          onClick={() => copy(`${c.carrierName} phone`, c.phone)}
                          className="opacity-55 hover:opacity-100 cursor-pointer"
                          title="Copy phone"
                        >
                          <ClipboardCopy className="w-3 h-3" />
                        </button>
                      </span>
                    ) : null}
                    {c.email ? (
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <a
                          href={`mailto:${c.email}`}
                          className="text-[var(--text-secondary)] hover:text-[var(--accent)] hover:underline inline-flex items-center gap-1 truncate max-w-[190px]"
                        >
                          <Mail className="w-3 h-3 shrink-0" />
                          <span className="truncate">{c.email}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => copy(`${c.carrierName} email`, c.email)}
                          className="opacity-55 hover:opacity-100 cursor-pointer shrink-0"
                          title="Copy email"
                        >
                          <ClipboardCopy className="w-3 h-3" />
                        </button>
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEdit(c)}
                    className="p-1.5 text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
                    title="Edit contact"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteContact(c.id)}
                    className="p-1.5 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                    title="Delete contact"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Add / Edit Contact Modal */}
      {editing ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={() => setEditing(null)} />
          <form
            onSubmit={saveContact}
            className="relative z-10 w-full max-w-[440px] glass-elevated rounded-[28px] p-6 flex flex-col gap-3.5 animate-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold">
                {isNew ? 'Add Carrier Contact' : 'Edit Carrier Contact'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="glass-btn rounded-full p-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Carrier Name *
              </label>
              <input
                required
                className="glass-input"
                value={editing.carrierName}
                onChange={(e) => setEditing({ ...editing, carrierName: e.target.value })}
                placeholder="e.g., Mutual of Omaha"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Contact / Rep Name
              </label>
              <input
                className="glass-input"
                value={editing.contactName}
                onChange={(e) => setEditing({ ...editing, contactName: e.target.value })}
                placeholder="e.g., Underwriting Desk or Sarah M."
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Phone Number
                </label>
                <input
                  className="glass-input"
                  value={editing.phone}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  placeholder="(800) 555-0100"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Support Email
                </label>
                <input
                  type="email"
                  className="glass-input"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  placeholder="support@carrier.com"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Notes / Extension
              </label>
              <input
                className="glass-input"
                value={editing.notes || ''}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                placeholder="e.g., Option 2 for pending apps"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
              >
                Save Contact
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
