import type { CrmTask } from '../types';
import { todayISO } from './storage';

const NOTIFIED_KEY = 'iagent_notified_tasks_v1';

function loadNotifiedMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(NOTIFIED_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveNotifiedMap(map: Record<string, string>) {
  try {
    window.localStorage.setItem(NOTIFIED_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function showAppNotification(
  title: string,
  body: string,
  tag = 'iagent-alert'
): Promise<boolean> {
  if (getNotificationPermission() !== 'granted') return false;
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/brand/iagent-icon-192-v3.png',
          badge: '/brand/iagent-icon-192-v3.png',
          tag,
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      icon: '/brand/iagent-icon-192-v3.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}

export async function dispatchDueTaskNotifications(tasks: CrmTask[]): Promise<number> {
  if (getNotificationPermission() !== 'granted') return 0;
  const today = todayISO();
  const notified = loadNotifiedMap();
  let sent = 0;

  for (const task of tasks) {
    if (task.completed) continue;
    if (task.dueDate > today) continue;
    if (notified[task.id] === today) continue;

    const isOverdue = task.dueDate < today;
    const ok = await showAppNotification(
      isOverdue ? `Overdue Task: ${task.title}` : `Due Today: ${task.title}`,
      task.dueTime
        ? `Scheduled for ${task.dueTime}${isOverdue ? ` (${task.dueDate})` : ''}.`
        : isOverdue
        ? `Was due ${task.dueDate}. Open iAgent to follow up.`
        : 'Open iAgent Tasks to complete or snooze.',
      `iagent-task-${task.id}`
    );
    if (ok) {
      notified[task.id] = today;
      sent += 1;
    }
    // Avoid flooding OS with too many simultaneous alerts at once
    if (sent >= 3) break;
  }

  if (sent > 0) {
    saveNotifiedMap(notified);
  }
  return sent;
}
