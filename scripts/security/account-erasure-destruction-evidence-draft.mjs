/** Synthetic form rehearsal for Russia's Order 179, paragraphs 2-8.
 * Real operation: OFF. No actual legal evidence, retention service, user
 * identifier collection or signature is authorized. The real minimum
 * reference, signatory, category/processor list, secure location and
 * retention policy require counsel and operator approval before activation.
 *
 * The technical proof, anonymized moderation history and backup replay
 * witness are deliberately separate. Never include a food diary, photo,
 * token, email, raw provider response, free-text reason or account profile.
 */
import {readVerifiedSyntheticClosureEvidence} from './account-erasure-durable-rehearsal.mjs';

const scope='local-disposable-synthetic-v1';
const categoryLabels=Object.freeze({
 nutrition:'ТЕСТ: питание и личные продукты',
 training:'ТЕСТ: тренировки',
 measurements:'ТЕСТ: замеры',
 profile:'ТЕСТ: профиль и настройки',
 service:'ТЕСТ: служебные связи',
 other:'ТЕСТ: прочие классифицированные личные записи',
});
const check=(condition,code)=>{if(!condition)throw Error(code);};

export async function draftSyntheticDestructionEvidence({journal,port,closureKey,review}){
 check(review?.scope===scope&&review.syntheticReviewOnly===true&&review.reviewVersion==='synthetic-order179-draft-v1','synthetic_review_required');
 check(review.categoriesByRelation&&Object.getPrototypeOf(review.categoriesByRelation)===Object.prototype,'review_categories_required');
 const proof=await readVerifiedSyntheticClosureEvidence({journal,port,closureKey});
 const keys=Object.keys(review.categoriesByRelation).sort();
 check(JSON.stringify(keys)===JSON.stringify(proof.erasedRelations),'review_relation_coverage_mismatch');
 const categories=proof.erasedRelations.map(r=>{
  const code=review.categoriesByRelation[r];
  check(Object.hasOwn(categoryLabels,code),'review_category_unknown');
  return categoryLabels[code];
 });
 // Auth and files are separate verified phases, not anonymous general
 // counters. A protected legal record, if eventually approved, is not
 // allowed to contain any contents or credentials.
 categories.push('ТЕСТ: учётная запись и сеансы входа');
 if(proof.removedMediaCount>0)categories.push('ТЕСТ: личные файлы');
 const common={
  subjectReference:'SYNTHETIC:'+proof.accountId,
  categories:[...new Set(categories)].sort(),
  systems:['ТЕСТ: база фиктивных записей','ТЕСТ: служба входа','ТЕСТ: хранилище файлов'],
  reason:'ТЕСТ: подтверждённое владельцем удаление',
  verifiedObservationAt:proof.observedAt,
 };
 const retainThrough=new Date(proof.observedAt);
 retainThrough.setUTCFullYear(retainThrough.getUTCFullYear()+3);
 return {
  status:'synthetic_unsigned_draft_only',
  completedErasure:false,hostedActivationAllowed:false,legalEvidenceIssued:false,
  productionRetentionEnabled:false,retentionPolicyApproved:false,
  technicalEvidenceDigest:proof.evidenceDigest,
  // Conservative candidate interval from final observation for counsel review;
  // the actual destruction date is not proven by a verification timestamp.
  // This is not a legal retention clock or a purge schedule.
  candidateRetainThrough:retainThrough.toISOString(),
  destructionDateForLegalAct:null,requiresConfirmedDestructionDate:true,
  actDraft:{...structuredClone(common),operator:'ТЕСТ: вымышленный оператор',
   processor:'ТЕСТ: вымышленный обработчик',
   responsiblePerson:'ТЕСТ: вымышленный подписант',
   method:'ТЕСТ: удаление записей, файлов и учётной записи в изолированной среде',
   signature:null,signatureRequired:true},
  eventExtractDraft:{...structuredClone(common)},
 };
}
