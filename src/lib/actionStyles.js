// Shared affordances for text and icon actions.
//
// These started as literals inside DistanceInput. The anchor panel needs the
// same look, and a second copy would drift the moment one of them is tweaked —
// the same reasoning the MAP_ACCENT comment in RouteMap calls out. Keep one
// copy and import it.
export const textActionClasses =
    "inline-flex min-h-6 items-center gap-1 rounded-md px-0.5 text-sm font-medium underline underline-offset-2 hover:text-foreground transition outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40";

export const iconActionClasses =
    "shrink-0 rounded-lg border border-border p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground transition outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-40";

// Compact action pair: the warning card's 32px / 4px-radius button geometry
// in the neutral palette, for rows outside the warning card. Labels inside
// these buttons are 14px spans because the global `button { font: inherit }`
// reset outranks Tailwind's font utilities on the button element.
export const compactGhostActionClasses =
    "inline-flex h-8 shrink-0 items-center gap-1 rounded-[4px] px-1 text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-40";

export const compactSolidActionClasses =
    "inline-flex h-8 shrink-0 items-center justify-center rounded-[4px] bg-primary px-1.5 text-primary-foreground transition-colors outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-40";
