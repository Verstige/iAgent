import React, { useState } from 'react';
import {
  ClipboardCopy,
  Edit3,
  Mail,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { CARRIER_QUICKLINKS } from '../data/onboardingSteps';
import type { CarrierContact } from '../types';
import { uid } from '../utils/storage';
import { ListGroup } from './GlassUI';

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
    onToast(isNew ? 'Carrier contact saved' : 'Contact updated', clean.carrierName, 'success');
  };

  const deleteContact = async (id: string) => {
    if (!window.confirm('Remove this carrier contact?')) return;
    await onSaveContacts(contacts.filter((c) => c.id !== id));
    onToast('Contact removed', undefined, 'info');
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
    onToast(`Added ${toAdd.length} carriers`, 'Official support numbers saved.', 'success');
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
      <div className="flex flex-col gap-3 h-full">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div>
            <h2 className="type-title-2">Carrier support</h2>
            <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
              Direct phone lines and rep contacts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {contacts.length < 3 ? (
              <button
                type="button"
                onClick={loadDefaults}
                className="text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 cursor-pointer transition-colors"
              >
                Load 11 lines
              </button>
            ) : null}
            <button
              type="button"
              onClick={openNew}
              className="glass-btn rounded-full px-3.5 py-1.5 text-[12.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </div>
        </div>

        {contacts.length > 3 ? (
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              className="glass-input !pl-10"
              placeholder="Search carrier, rep, or phone…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        ) : null}

        {filtered.length === 0 ? (
          <div className="rounded-[20px] border border-dashed border-[var(--divider)] p-8 text-center flex flex-col items-center gap-3">
            <p className="text-[13.5px] text-[var(--text-secondary)] max-w-sm">
              No carrier contacts saved yet. Add your rep or load the 11 official support lines.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={loadDefaults}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
              >
                Load official lines
              </button>
              <button
                type="button"
                onClick={openNew}
                className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add contact
              </button>
            </div>
          </div>
        ) : (
          <ListGroup className="max-h-[340px] overflow-y-auto">
            {filtered.map((c) => (
              <div
                key={c.id}
                className="px-4 py-3.5 flex items-start justify-between gap-3 hover:bg-[var(--bg-fill)] transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                      {c.carrierName}
                    </p>
                    {c.contactName ? (
                      <span className="text-[12.5px] text-[var(--text-muted)] truncate">
                        {c.contactName}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
                    {c.phone ? (
                      <span className="inline-flex items-center gap-1.5">
                        <a
                          href={`tel:${c.phone}`}
                          className="font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 tabular-nums"
                        >
                          <Phone className="w-3 h-3" /> {c.phone}
                        </a>
                        <button
                          type="button"
                          onClick={() => copy(`${c.carrierName} phone`, c.phone)}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                          title="Copy phone"
                        >
                          <ClipboardCopy className="w-3 h-3" />
                        </button>
                      </span>
                    ) : null}
                    {c.email ? (
                      <span className="inline-flex items-center gap-1.5 min-w-0">
                        <a
                          href={`mailto:${c.email}`}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline inline-flex items-center gap-1 truncate max-w-[200px]"
                        >
                          <Mail className="w-3 h-3 shrink-0" />
                          <span className="truncate">{c.email}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => copy(`${c.carrierName} email`, c.email)}
                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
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
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-fill-hover)] cursor-pointer"
                    title="Edit contact"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteContact(c.id)}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] cursor-pointer"
                    title="Delete contact"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </ListGroup>
        )}
      </div>

      {editing ? (
        <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-sm" onClick={() => setEditing(null)} />
          <form
            onSubmit={saveContact}
            className="relative z-10 w-full max-w-[440px] glass-elevated rounded-t-[24px] sm:rounded-[24px] p-6 flex flex-col gap-4 animate-sheet safe-pb"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[17px] font-semibold">
                {isNew ? 'Add carrier contact' : 'Edit carrier contact'}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="w-8 h-8 rounded-full bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Carrier name *
              </label>
              <input
                required
                className="glass-input"
                value={editing.carrierName}
                onChange={(e) => setEditing({ ...editing, carrierName: e.target.value })}
                placeholder="Mutual of Omaha"
              />
            </div>
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Contact or rep name
              </label>
              <input
                className="glass-input"
                value={editing.contactName}
                onChange={(e) => setEditing({ ...editing, contactName: e.target.value })}
                placeholder="Underwriting Desk"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Phone number
                </label>
                <input
                  className="glass-input"
                  value={editing.phone}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  placeholder="(800) 555-0100"
                />
              </div>
              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Support email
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
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Notes or extension
              </label>
              <input
                className="glass-input"
                value={editing.notes || ''}
                onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                placeholder="Option 2 for pending apps"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-medium cursor-pointer"
              >
                Save contact
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
