import { create } from 'zustand';

interface Question {
  text: string;
  /** Only something to read: one button, no choice. */
  notice: boolean;
  answer: (yes: boolean) => void;
}

/** What is waiting for the user, oldest first. Drawn by components/AskHost. */
export const useQuestions = create<{ list: Question[] }>(() => ({ list: [] }));

function put(text: string, notice: boolean): Promise<boolean> {
  return new Promise((done) => {
    const q: Question = {
      text,
      notice,
      answer: (yes) => {
        useQuestions.setState((s) => ({ list: s.list.filter((x) => x !== q) }));
        done(yes);
      },
    };
    useQuestions.setState((s) => ({ list: [...s.list, q] }));
  });
}

/**
 * Asks before a step, in place of the browser's confirm(): its buttons are in the phone's language, which may not be Arabic.
 * `onYes` runs only when the user agrees.
 */
export async function ask(text: string, onYes?: () => unknown): Promise<boolean> {
  const yes = await put(text, false);
  if (yes) onYes?.();
  return yes;
}

/** Tells something the user must see, in place of the browser's alert(). */
export const tell = (text: string) => void put(text, true);
