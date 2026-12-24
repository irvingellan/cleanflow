import { render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useBackGesture } from "../../components/shell/screenNavigation.js";
import { TranslationProvider } from "../../i18n/translations.js";
import { trackHistorySteps } from "../../test/historySteps.js";
import { CleanerProfileSuccess } from "./CleanerProfileForm.jsx";

it("the phone's back gesture leaves the saved cleaner as its button does", () => {
  const history = trackHistorySteps();
  const onBack = vi.fn();
  function App() {
    useBackGesture(null, 1);
    return <CleanerProfileSuccess cleaner={{ name: "Demo One", wasCreated: true }} backLabel="cleaners.backToDirectory" onBack={onBack} />;
  }
  render(<TranslationProvider><App /></TranslationProvider>);
  history.step(-1);
  expect(onBack).toHaveBeenCalledOnce();
  history.restore();
});
