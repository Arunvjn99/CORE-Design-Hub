/** Daily design fact and team challenge: the same for everyone in the team on a given day. */

export const DESIGN_FACTS: { text: string; source: string | null }[] = [
  {
    text: 'Hick’s law: the time to choose grows with the number and complexity of choices. Fewer, clearer options speed decisions.',
    source: 'Hick & Hyman, 1952',
  },
  {
    text: 'Fitts’s law: a target is faster to hit when it is bigger and closer. Put primary actions where the pointer or thumb already is.',
    source: 'Paul Fitts, 1954',
  },
  {
    text: 'Jakob’s law: people spend most of their time on other sites, so they expect yours to work the same way.',
    source: 'Nielsen Norman Group',
  },
  {
    text: 'People form a first visual impression of a web page in about 50 milliseconds.',
    source: 'Lindgaard et al., 2006',
  },
  {
    text: 'The aesthetic-usability effect: people perceive attractive designs as easier to use, and forgive them small problems.',
    source: 'Kurosu & Kashimura, 1995',
  },
  {
    text: 'WCAG AA asks for a contrast ratio of at least 4.5:1 for body text and 3:1 for large text and UI components.',
    source: 'WCAG 2.2',
  },
  {
    text: 'The Doherty threshold: productivity soars when a system responds in under about 400 ms.',
    source: 'Doherty & Thadani, IBM, 1982',
  },
  {
    text: 'About 1 in 12 men and 1 in 200 women have some form of colour-vision deficiency. Never use colour as the only signal.',
    source: 'Colour Blind Awareness',
  },
  {
    text: 'Apple recommends touch targets of at least 44×44 pt; Material Design recommends 48×48 dp.',
    source: 'Apple HIG · Material Design',
  },
  {
    text: 'The serial position effect: people best remember the first and last items in a list. Put key actions at the ends.',
    source: 'Ebbinghaus',
  },
  {
    text: 'The Von Restorff (isolation) effect: the item that differs most from the rest is the one people remember.',
    source: 'Hedwig von Restorff, 1933',
  },
  {
    text: 'Tesler’s law: every system has complexity that cannot be removed — only moved. Decide whether users or the system carry it.',
    source: 'Larry Tesler',
  },
  {
    text: 'The peak-end rule: people judge an experience by its most intense moment and its end, not the average.',
    source: 'Kahneman et al.',
  },
  {
    text: 'The goal-gradient effect: people speed up as they get closer to a goal. Show progress in long flows.',
    source: 'Clark Hull, 1932',
  },
  {
    text: 'The Zeigarnik effect: unfinished tasks stay on our minds. Progress indicators and checklists use this well.',
    source: 'Bluma Zeigarnik, 1927',
  },
  {
    text: 'Law of proximity: things placed close together are seen as a group. Spacing is a grouping tool, not just decoration.',
    source: 'Gestalt psychology',
  },
  {
    text: 'Law of common region: elements inside a shared boundary (a card, a box) are seen as related.',
    source: 'Gestalt psychology',
  },
  {
    text: 'Miller’s “7 ± 2” is often misused: chunking helps memory, but menus don’t need to be limited to seven items.',
    source: 'George Miller, 1956',
  },
  {
    text: 'Banner blindness: people learn to ignore anything that looks like an ad — including real content styled like one.',
    source: 'Benway & Lane, 1998',
  },
  {
    text: 'Testing with about five users finds most of the usability problems in a design; test small and often.',
    source: 'Nielsen & Landauer, 1993',
  },
  {
    text: 'Postel’s law for forms: be liberal in what you accept (spaces in card numbers, any date format) and strict in what you send.',
    source: 'Jon Postel',
  },
  {
    text: 'Most people scan pages instead of reading them word by word, often in an F-shaped pattern on text-heavy pages.',
    source: 'Nielsen Norman Group, 2006',
  },
  {
    text: 'Placeholder text is not a label: it disappears on input, has low contrast and hurts memory and accessibility.',
    source: 'Nielsen Norman Group',
  },
  {
    text: 'Line length of roughly 50–75 characters is the comfortable range for reading body text.',
    source: 'Bringhurst, The Elements of Typographic Style',
  },
  {
    text: 'Reduced motion matters: honour prefers-reduced-motion — large movements can trigger vestibular disorders.',
    source: 'WCAG 2.3.3',
  },
  {
    text: 'Occam’s razor in UI: among designs that work equally well, choose the one with the fewest parts.',
    source: 'William of Ockham',
  },
  {
    text: 'The Pareto principle: about 80% of use comes from 20% of features. Make those few effortless.',
    source: 'Vilfredo Pareto',
  },
  {
    text: 'Skeleton screens make waiting feel shorter than spinners because they show structure and progress.',
    source: 'Luke Wroblewski',
  },
  {
    text: 'Error messages work best when they say what happened, why, and exactly how to fix it — in plain words, next to the field.',
    source: 'Nielsen Norman Group',
  },
  {
    text: 'Dark mode is not inverted colours: use dark grey surfaces, lighter elevated layers and desaturated accents.',
    source: 'Material Design',
  },
];

export const DESIGN_CHALLENGES: { title: string; brief: string; minutes: number }[] = [
  {
    title: 'Fix one error message',
    brief:
      'Pick a real error message in our product. Rewrite it to say what happened, why, and how to fix it. Share before / after.',
    minutes: 15,
  },
  {
    title: 'Five-second test',
    brief:
      'Show one of your screens to a teammate for 5 seconds. Ask what the page is for and what they would click. Note one change.',
    minutes: 10,
  },
  {
    title: 'Contrast audit',
    brief:
      'Run a contrast checker over one screen (text, icons, borders). Fix every pair below 4.5:1 for text or 3:1 for UI.',
    minutes: 20,
  },
  {
    title: 'Crazy 8s',
    brief:
      'Fold a page into 8 panels and sketch 8 different layouts for the same screen in 8 minutes. Pick the best one.',
    minutes: 10,
  },
  {
    title: 'Half the fields',
    brief:
      'Take a form you own and remove or merge fields until it has half as many. What did you learn about what is really needed?',
    minutes: 20,
  },
  {
    title: 'Empty state glow-up',
    brief:
      'Design the empty state of one list: explain what goes here, why it matters and one clear first action.',
    minutes: 20,
  },
  {
    title: 'Thumb zone check',
    brief:
      'Open one mobile screen and mark which actions sit outside the easy thumb zone. Move the primary action into reach.',
    minutes: 15,
  },
  {
    title: 'Keyboard-only run',
    brief:
      'Complete one flow using only the keyboard. Note every place focus got lost or invisible.',
    minutes: 15,
  },
  {
    title: 'Microcopy swap',
    brief:
      'Rewrite every button label on one screen as a clear verb + object ("Save draft", not "OK"). Share the list.',
    minutes: 10,
  },
  {
    title: 'Loading, three ways',
    brief:
      'Design a skeleton, a progress state and an optimistic update for the same action. Which feels fastest?',
    minutes: 25,
  },
  {
    title: 'Dark mode one screen',
    brief:
      'Convert one screen to dark mode using tokens only — no hard-coded colours. Check contrast again.',
    minutes: 25,
  },
  {
    title: 'Steal like a designer',
    brief:
      'Find one pattern from today’s Design pulse articles you could use. Mock it into one of our screens.',
    minutes: 20,
  },
  {
    title: 'One-colour wireframe',
    brief:
      'Redraw a busy screen in greyscale with only one accent colour. Does the hierarchy still work?',
    minutes: 15,
  },
  {
    title: 'Explain it to a new joiner',
    brief:
      'Write the 3-sentence explanation of a screen a new team member would need. Then make the UI say it.',
    minutes: 10,
  },
  {
    title: 'Data table makeover',
    brief:
      'Improve one table: right-align numbers, add sensible defaults for sorting, and make the key column stand out.',
    minutes: 25,
  },
  {
    title: 'Accessible names hunt',
    brief: 'Check every icon button on one screen has an accessible name. Add the missing ones.',
    minutes: 15,
  },
  {
    title: 'Consistency sweep',
    brief:
      'Find three places where the same thing looks or reads differently in our product. Propose one standard.',
    minutes: 20,
  },
  {
    title: 'Undo instead of confirm',
    brief:
      'Find one “Are you sure?” dialog and redesign it as an action with Undo. When is the dialog still needed?',
    minutes: 15,
  },
  {
    title: 'Spacing rhythm',
    brief: 'Re-space one screen using only the 4/8 px scale. Share before / after side by side.',
    minutes: 20,
  },
  {
    title: 'AI-assisted variant',
    brief:
      'Ask an AI tool for three alternative layouts of one screen. Pick one idea worth keeping and explain why.',
    minutes: 20,
  },
];

/** Day number (UTC) so everyone sees the same fact and challenge on the same date. */
const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

export function dailyFact(iso: string) {
  return (
    DESIGN_FACTS[dayNumber(iso) % DESIGN_FACTS.length] ??
    (DESIGN_FACTS[0] as (typeof DESIGN_FACTS)[number])
  );
}

export function dailyChallenge(iso: string) {
  // A different step than the facts so the pair changes independently.
  return (
    DESIGN_CHALLENGES[(dayNumber(iso) * 7) % DESIGN_CHALLENGES.length] ??
    (DESIGN_CHALLENGES[0] as (typeof DESIGN_CHALLENGES)[number])
  );
}
