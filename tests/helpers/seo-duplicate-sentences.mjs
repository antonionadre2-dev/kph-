/** Compare public article sentences, without global chrome or numeric price cells.
 * City names and numeric quantities are normalized so mere substitutions do not
 * count as unique writing. Sentence bodies need at least six words.
 */
export function articleSentences(html,locale='de') {
  const main=html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||html;
  const article=main.replace(/<(?:nav|table|header)\b[^>]*>[\s\S]*?<\/(?:nav|table|header)>/gi,'');
  const decode=text=>text.replace(/<[^>]*>/g,' ').replace(/&(?:amp|lt|gt|quot|#x27|#39|nbsp);/g,entity=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#x27;':"'",'&#39;':"'",'&nbsp;':' '})[entity]).replace(/\s+/g,' ').trim();
  const blocks=[...article.matchAll(/<(?:p|blockquote|li)\b[^>]*>([\s\S]*?)<\/(?:p|blockquote|li)>/gi)].map(match=>decode(match[1]));
  const segmenter=new Intl.Segmenter(locale,{granularity:'sentence'});
  return new Set(blocks.flatMap(block=>[...segmenter.segment(block)].map(entry=>entry.segment.trim()))
    .filter(sentence=>(sentence.match(/[\p{L}\p{N}]+/gu)||[]).length>=6)
    .map(sentence=>sentence.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
      .replace(/zurich|zuerich|zurique|zurigo|winterthur|winterthour|schaffhausen|schaffhouse|sciaffusa/g,'{city}')
      .replace(/\d+(?:[.,]\d+)*/g,'#').replace(/[^\p{L}{}#]+/gu,' ').trim()));
}
export function duplicateSentenceMetric(html,otherCityHtml,locale='de') {
  const target=articleSentences(html,locale),others=new Set(otherCityHtml.flatMap(other=>[...articleSentences(other,locale)]));
  const duplicated=[...target].filter(sentence=>others.has(sentence));
  return {sentences:target.size,duplicates:duplicated.length,ratio:target.size?duplicated.length/target.size:0};
}
