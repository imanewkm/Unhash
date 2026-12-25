import { Link } from "react-router-dom";
import { Page } from "../components/ui";
import { useI18n, useTitle } from "../lib/i18n";

export function NotFoundPage(): JSX.Element {
  const { t } = useI18n();
  useTitle(t.notFound.title);
  return (
    <Page band={<h1>{t.notFound.title}</h1>}>
      <Link to="/" className="link">
        {t.notFound.back}
      </Link>
    </Page>
  );
}
