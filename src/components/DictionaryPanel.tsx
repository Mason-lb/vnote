import {
  AlertCircle,
  BookOpen,
  ExternalLink,
  Languages,
  Loader2,
  RefreshCw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { WordDetail } from '../types';
import { cn } from '../utils';

const POS_ZH: Record<string, string> = {
  noun: '名词',
  verb: '动词',
  adjective: '形容词',
  adverb: '副词',
  pronoun: '代词',
  preposition: '介词',
  conjunction: '连词',
  interjection: '感叹词',
  determiner: '限定词',
  numeral: '数词',
  article: '冠词',
  exclamation: '感叹词',
};

interface DictionaryPanelProps {
  word: WordDetail;
  onEnrich: () => void;
}

function Skeleton() {
  return (
    <div className="dictionary-skeleton" aria-label="正在获取释义">
      <div className="skeleton-line w-30" />
      <div className="skeleton-line w-90" />
      <div className="skeleton-line w-75" />
      <div className="skeleton-line w-60" />
      <div className="skeleton-line w-25" />
      <div className="skeleton-line w-85" />
      <div className="skeleton-line w-70" />
    </div>
  );
}

export function DictionaryPanel({ word, onEnrich }: DictionaryPanelProps) {
  const dictionary = word.dictionary;
  const loading = word.dictionaryStatus === 'loading';
  const sourceUrl = dictionary?.sourceUrls?.[0] ?? null;
  const phoneticTexts = [
    ...new Set(
      (dictionary?.phonetics ?? [])
        .map((item) => item.text?.trim())
        .filter((text): text is string => Boolean(text)),
    ),
  ].slice(0, 3);
  const allSynonyms = [...new Set([...(dictionary?.synonyms ?? []), ...(dictionary?.meanings ?? []).flatMap((meaning) => meaning.synonyms)])].slice(0, 14);
  const allAntonyms = [...new Set([...(dictionary?.antonyms ?? []), ...(dictionary?.meanings ?? []).flatMap((meaning) => meaning.antonyms)])].slice(0, 10);

  return (
    <section className="panel dictionary-panel">
      <div className="panel-head">
        <div className="panel-title">
          <BookOpen size={16} />
          <h2>释义</h2>
          <span className="panel-en">Dictionary</span>
        </div>
        <div className="panel-head-actions">
          {dictionary && (
            <button
              type="button"
              className="text-button"
              onClick={onEnrich}
              disabled={loading}
              title="重新从网络获取释义"
            >
              <RefreshCw size={13} className={cn(loading && 'spin')} />
              {loading ? '更新中' : '刷新'}
            </button>
          )}
          {sourceUrl && (
            <a className="icon-link" href={sourceUrl} target="_blank" rel="noreferrer" title="查看词典来源">
              <ExternalLink size={14} />
            </a>
          )}
        </div>
      </div>

      {loading && !dictionary && <Skeleton />}

      {!loading && !dictionary && (
        <div className={cn('dictionary-empty', word.dictionaryStatus === 'error' && 'has-error')}>
          {word.dictionaryStatus === 'error' ? (
            <AlertCircle size={22} />
          ) : (
            <Sparkles size={22} />
          )}
          <div>
            <h3>
              {word.dictionaryStatus === 'error' ? '词典获取失败' : '还没有获取释义'}
            </h3>
            <p>
              {word.dictionaryStatus === 'error'
                ? word.dictionaryError || '网络暂时不可用，可以稍后重试。'
                : '从 dictionaryapi.dev 拉取音标、释义和例句，并补充同义词。'}
            </p>
          </div>
          <button type="button" className="secondary-button" onClick={onEnrich}>
            {word.dictionaryStatus === 'error' ? <RefreshCw size={14} /> : <Sparkles size={14} />}
            {word.dictionaryStatus === 'error' ? '重试' : '获取释义'}
          </button>
        </div>
      )}

      {dictionary && (
        <div className="dictionary-content">
          {word.dictionaryStatus === 'error' && (
            <div className="inline-alert">
              <AlertCircle size={14} />
              {word.dictionaryError || '刷新失败，显示的是上次获取的内容。'}
            </div>
          )}

          {dictionary.chinese && dictionary.chinese.groups.length > 0 && (
            <div className="chinese-definitions">
              <div className="chinese-head">
                <Languages size={14} />
                <span>中文释义</span>
                <span className="chinese-source">
                  {dictionary.chinese.source === 'youdao' ? '有道词典' : 'AI 翻译'}
                </span>
              </div>
              {dictionary.chinese.groups.map((group, groupIndex) => (
                <div className="chinese-group" key={`${group.partOfSpeech}-${groupIndex}`}>
                  {group.partOfSpeech && <span className="chinese-pos">{group.partOfSpeech}</span>}
                  <ul>
                    {group.definitions.map((definition) => (
                      <li key={definition}>{definition}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {phoneticTexts.length > 0 && (
            <div className="dictionary-phonetics">
              <Volume2 size={14} />
              {phoneticTexts.map((text, index) => (
                <span key={`${text}-${index}`} className="dictionary-phonetic">
                  {text}
                </span>
              ))}
              <span className="dictionary-source-label">
                {dictionary.source.includes('dictionaryapi') ? 'dictionaryapi.dev' : dictionary.source}
              </span>
            </div>
          )}

          {dictionary.meanings.map((meaning, meaningIndex) => (
            <div className="meaning-block" key={`${meaning.partOfSpeech}-${meaningIndex}`}>
              <div className="meaning-pos">
                <span>{meaning.partOfSpeech || 'word'}</span>
                {POS_ZH[meaning.partOfSpeech] && <em>{POS_ZH[meaning.partOfSpeech]}</em>}
              </div>
              <ol className="definition-list">
                {meaning.definitions.map((definition, definitionIndex) => (
                  <li key={definitionIndex}>
                    <p className="definition-text">{definition.definition}</p>
                    {definition.example && (
                      <p className="definition-example">“{definition.example}”</p>
                    )}
                    {definition.synonyms.length > 0 && (
                      <div className="definition-synonyms">
                        <span>近义</span>
                        {definition.synonyms.slice(0, 6).map((synonym) => (
                          <span className="tiny-chip" key={synonym}>
                            {synonym}
                          </span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          ))}

          {(allSynonyms.length > 0 || allAntonyms.length > 0) && (
            <div className="word-relations">
              {allSynonyms.length > 0 && (
                <div className="relation-row">
                  <span className="relation-label">近义词</span>
                  <div className="chip-list">
                    {allSynonyms.map((item) => (
                      <span className="chip" key={item}>
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {allAntonyms.length > 0 && (
                <div className="relation-row">
                  <span className="relation-label">反义词</span>
                  <div className="chip-list">
                    {allAntonyms.map((item) => (
                      <span className="chip subtle" key={item}>
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {dictionary.related.length > 0 && (
            <div className="word-relations">
              <div className="relation-row">
                <span className="relation-label">联想词</span>
                <div className="chip-list">
                  {dictionary.related.slice(0, 12).map((item) => (
                    <span className="chip ghost" key={item}>
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {dictionary.origin && (
            <div className="dictionary-origin">
              <span>词源</span>
              <p>{dictionary.origin}</p>
            </div>
          )}

          <div className="dictionary-foot">
            <span>来源 dictionaryapi.dev · Datamuse</span>
            {dictionary.fetchedAt && <span>更新于 {new Date(dictionary.fetchedAt).toLocaleDateString('zh-CN')}</span>}
          </div>
        </div>
      )}

      {loading && dictionary && (
        <div className="dictionary-loading-overlay">
          <Loader2 size={16} className="spin" />
          正在刷新
        </div>
      )}
    </section>
  );
}
