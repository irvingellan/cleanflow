// The stylesheets of src/main.jsx, in its order, for the screens that are checked with the app's real look.
import "../../src/features/jobs/compactServiceLifecycle.css";
import "../../src/features/jobs/serviceLifecycle.css";
import "../../src/features/jobs/CleanerSelectionContext.css";
import "@fontsource-variable/inter/wght.css";
import "../../src/index.css";
import "../../src/styles/system.css";
import "../../src/styles/shell.css";
import "../../src/styles/workspace.css";
import "../../src/styles/services.css";
import "../../src/styles/checklist.css";
import "../../src/styles/checklistReview.css";
import "../../src/styles/directories.css";
import "../../src/styles/recordPage.css";
import "../../src/styles/formPage.css";
import "../../src/styles/periodPage.css";

/** The app loads the styles of a lazy screen after its own, so they go last here too. */
export function lazyStylesLast() {
  for (const name of ["jobArchiveControl", "servicesToSortOut", "repeatingServices"]) {
    for (const style of document.querySelectorAll(`style[data-vite-dev-id$="/${name}.css"]`)) document.head.append(style);
  }
}
