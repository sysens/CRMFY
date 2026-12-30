export interface NotificationListItem {
  id: string | number;
  onClick: () => void;
  subtitle: string;
  time: string;
  title: string;
}

function NotificationList({ notifications }: { notifications: NotificationListItem[] }) {
  return (
    <ul className="space-y-1 rounded-2xl bg-neutral-200 p-2 text-neutral-950 dark:bg-neutral-900 dark:text-neutral-50">
      {notifications.map((notification) => (
        <li key={notification.id}>
          <button
            type="button"
            className="w-full rounded-xl bg-neutral-50 px-4 py-2 text-left shadow-sm outline-none transition-shadow hover:shadow-lg focus-visible:ring-2 focus-visible:ring-ring dark:bg-neutral-800"
            onClick={notification.onClick}
          >
            <span className="block text-sm font-medium">{notification.title}</span>
            <span className="block break-words text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {notification.time}&nbsp;•&nbsp;{notification.subtitle}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export { NotificationList };
