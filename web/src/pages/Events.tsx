import { EventList } from "../components/EventList";
import { useI18n, useTitle } from "../lib/i18n";

export function EventsPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.event.title);
  return (
    <>
      <h1>{t.event.title}</h1>
      <p className="mb-6 mt-3 max-w-2xl">{t.event.intro}</p>
      <EventList />
    </>
  );
}
