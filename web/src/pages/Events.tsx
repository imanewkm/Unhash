import { EventList } from "../components/EventList";
import { Page } from "../components/ui";
import { useI18n, useTitle } from "../lib/i18n";

export function EventsPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.event.title);
  return (
    <Page
      band={
        <>
          <h1>{t.event.title}</h1>
          <p className="mt-3 max-w-2xl text-pale">{t.event.intro}</p>
        </>
      }
    >
      <EventList />
    </Page>
  );
}
