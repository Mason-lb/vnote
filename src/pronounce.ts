export type Accent = 'us' | 'uk';

let activeAudio: HTMLAudioElement | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;

export function stopPronunciation(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (activeUtterance) {
    window.speechSynthesis?.cancel();
    activeUtterance = null;
  }
}

function playAudio(url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const audio = new Audio(url);
    activeAudio = audio;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      audio.onended = null;
      audio.onerror = null;
      if (activeAudio === audio) activeAudio = null;
      if (ok) resolve();
      else reject(new Error('audio failed'));
    };
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    audio.play().catch(() => finish(false));
  });
}

function speak(text: string, accent: Accent): Promise<void> {
  return new Promise((resolve, reject) => {
    const synth = window.speechSynthesis;
    if (!synth) {
      reject(new Error('speech synthesis unavailable'));
      return;
    }
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    activeUtterance = utterance;
    utterance.lang = accent === 'uk' ? 'en-GB' : 'en-US';
    utterance.rate = 0.9;
    const voices = synth.getVoices();
    const preferred =
      voices.find((voice) => voice.lang === utterance.lang && voice.localService) ??
      voices.find((voice) => voice.lang === utterance.lang);
    if (preferred) utterance.voice = preferred;
    utterance.onend = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      resolve();
    };
    utterance.onerror = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      reject(new Error('speech synthesis failed'));
    };
    synth.speak(utterance);
  });
}

export async function pronounce(
  word: string,
  accent: Accent,
  dictionaryAudio?: string,
): Promise<void> {
  stopPronunciation();
  const youdaoUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=${
    accent === 'uk' ? 1 : 2
  }`;
  const sources = [dictionaryAudio, youdaoUrl].filter(
    (value, index, all): value is string => Boolean(value) && all.indexOf(value) === index,
  );

  for (const source of sources) {
    try {
      await playAudio(source);
      return;
    } catch {
      // Try the next audio source, then fall back to on-device speech synthesis.
    }
  }

  try {
    await speak(word, accent);
  } catch {
    throw new Error('这个浏览器暂时无法播放发音。');
  }
}

export function dictionaryAudioFor(
  phonetics: { audio?: string }[],
  accent: Accent,
): string | undefined {
  const withAudio = phonetics.filter((item) => Boolean(item.audio));
  const marker = accent === 'uk' ? /-uk|-gb|uk\./i : /-us|us\./i;
  return (withAudio.find((item) => marker.test(item.audio ?? '')) ?? withAudio[0])?.audio;
}
