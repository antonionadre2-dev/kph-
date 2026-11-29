import React from 'react';
import { useTranslation } from '../i18n';
import { LocalSeoContent } from './LocalSeoContent';

/** Interactive route for a reviewed guide; the server renders the same content. */
export function GuidePage({ guideId }: { guideId: string }) {
  const { language } = useTranslation();
  return <LocalSeoContent language={language} route={{ kind: 'guide', guideId }} />;
}
