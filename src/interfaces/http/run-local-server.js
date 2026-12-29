#!/usr/bin/env node
import '../../config/apply-feature-toggles.js';
import {schedulerReadiness} from '../../application/scheduler-readiness.js';
import {runSchedulerSheet} from '../../application/cloud-scheduler-runner.js';
import {createAssignmentEvidenceStore} from '../../infrastructure/applications/sqlite-assignment-evidence.js';
import {createApplicationIntelligenceStore} from '../../infrastructure/applications/sqlite-application-intelligence.js';
import {createApplicationIntelligence} from '../../application/application-intelligence.js';
import {createApplicationPackExporter} from '../../infrastructure/applications/application-pack-exporter.js';
import {createCvPolisher} from '../../infrastructure/refinement/perplexity-cv-polishing-adapter.js';
import {createWordPdfConverter} from '../../infrastructure/documents/word-pdf-converter.js';
import {createTailoredPdfFiles} from '../../infrastructure/applications/tailored-cv-pdf-files.js';
import {createApplicationOutputFolder} from '../../infrastructure/applications/application-output-folder.js';
import {createExplorerFolderOpener} from '../../infrastructure/applications/explorer-folder-opener.js';
import {createWorkflowAutomationStore} from '../../infrastructure/applications/sqlite-workflow-automation-store.js';
import {createSendQueueStore} from '../../infrastructure/send-queue/sqlite-send-queue-store.js';
import {createOrganisationResearchService} from '../../application/organisation-research-cache.js';
import {providerTimeLimitMs} from '../../infrastructure/provider-time-limit.js';
import {createJsonEmailDomainStore} from '../../infrastructure/applications/json-email-domain-store.js';
import {installCrashHandlers,takePreviousCrash} from '../../infrastructure/crash-record.js';
import {createSystemCheckProbes} from '../../infrastructure/system-check-probes.js';
import {runSystemCheck} from '../../application/system-check.js';
import {createGmailAuthorisation} from '../../application/gmail-authorisation/gmail-authorisation.js';
import {createPkce,createLoopbackCallbacks,createGoogleOAuth,createEnvTokenFile,startedEnvFile} from '../../infrastructure/gmail-authorisation/gmail-authorisation-adapters.js';
import {createApplicationInsightsStore} from '../../infrastructure/applications/sqlite-application-insights-store.js';
import {createApplicationAnswersStore} from '../../infrastructure/applications/sqlite-application-answers-store.js';
import {createReplyThreadsStore} from '../../infrastructure/applications/sqlite-reply-threads-store.js';
import {createOwnerCertificationsReader} from '../../infrastructure/owner-certifications-file.js';
import {createQuestionAnswerWriter} from '../../infrastructure/refinement/perplexity-question-answer-adapter.js';
import {createRecruiterReplyWriter} from '../../infrastructure/refinement/perplexity-recruiter-reply-adapter.js';
import {createEvidenceDraftWriter} from '../../infrastructure/refinement/perplexity-evidence-draft-adapter.js';
import {createAdvertRequirementsReader} from '../../infrastructure/refinement/perplexity-advert-requirements-adapter.js';
import {createToneTiebreakReader} from '../../infrastructure/refinement/perplexity-tone-tiebreak-adapter.js';
import {createAdvertRequirementsFileStore} from '../../infrastructure/advert-requirements-file.js';
import {createEmailOpenSignalsFileStore} from '../../infrastructure/email-open-signals-file.js';
import {createLinkTrackingFileStore} from '../../infrastructure/link-tracking-file.js';
import {createLinkTracker} from '../../application/link-tracking.js';
import {createLinkClicksFileStore} from '../../infrastructure/link-clicks-file.js';
import {createInsightsSnapshot} from '../../application/insights-snapshot.js';
import {createEvidenceLearning} from '../../application/evidence-learning.js';
import {attachIndexedText,withoutCvText,describeSections} from '../../application/cv-text-index.js';
import {createTemplateCoverLetterDocuments} from '../../infrastructure/documents/template-cover-letter.js';
import {createSqliteJobImportStore} from '../../infrastructure/applications/sqlite-job-import-store.js';
import {createSlowStepMonitor} from '../../infrastructure/slow-step-monitor.js';
import { gmailLoadedEnvironment } from '../../application/gmail-runtime-diagnostics.js';
import {createSqliteReviewStore} from '../../infrastructure/applications/sqlite-review-store.js';
import { createOutreachRepository } from '../../infrastructure/outreach/sqlite-outreach-repository.js';

import { createRecruiterContactStore } from "../../application/recruiter-contact-store.js";
import { createRecruiterContactImportService } from "../../application/import-recruiter-contacts.js";
import {deploymentRuntime} from '../../config/deployment-runtime.js';
import {createAchievementEvidenceService} from '../../application/achievement-evidence.js';
import { loadRuntimeConfig } from '../../config/load-runtime-config.js';
import {
  createFileTemplateRepository
} from '../../infrastructure/templates/file-template-repository.js';
import {
  createJsonCvInventoryRepository
} from '../../infrastructure/cv-inventory/json-cv-inventory-repository.js';
import {
  prepareApplicationFromRepositories
} from '../../application/prepare-application-from-repositories.js';
import {
  researchOrganization
} from '../../application/research-organization.js';
import {
  createPerplexityCompanyResearchAdapter
} from '../../infrastructure/research/perplexity-company-research-adapter.js';
import {
  createPerplexityCoverLetterRefinementAdapter
} from '../../infrastructure/refinement/perplexity-cover-letter-refinement-adapter.js';
import { createCvDocumentAdapter } from '../../infrastructure/documents/cv-document-adapter.js';
import { createSelectedCvEvidenceLoader } from '../../application/selected-cv-evidence-loader.js';
import { createLocalServer } from './create-local-server.js';
import {featureEnabled} from '../../config/feature-toggles.js';
import {createSqliteJobScoutStore,JOB_SCOUT_DB} from '../../infrastructure/job-scout/sqlite-job-scout-store.js';
import {createSqliteAdvertRoutesStore,ADVERT_ROUTES_DB} from '../../infrastructure/portal-applications/sqlite-advert-routes-store.js';
import {createSqlitePortalApplicationsStore,PORTAL_APPLICATIONS_DB} from '../../infrastructure/portal-applications/sqlite-portal-applications-store.js';
import {createSqliteApplyOnlineLeadsStore,APPLY_ONLINE_LEADS_DB} from '../../infrastructure/apply-online-leads/sqlite-apply-online-leads-store.js';
import {createSqliteToneDecisionStore,TONE_DECISIONS_DB} from '../../infrastructure/tone-advisor/sqlite-tone-decision-store.js';
import {createGmailJobAlertSource,createCareerAlertSource} from '../../application/job-scout/advert-sources.js';
import {createJobScoutDailyTrigger} from '../../application/job-scout/daily-trigger.js';
import {createJobScoutReviewer} from '../../infrastructure/refinement/perplexity-job-scout-adapter.js';
import {readJobAlerts,gmailReplyReadingEnabled} from '../../application/gmail-reply-reader.js';
import { installCvLibrary } from './cv-library-v1.js';
import {resolveCvLibraryRuntime,assertSharedCvReady} from '../../config/shared-cv-library-runtime.js';
import {resolveEvidenceLibraryPath} from '../../config/evidence-library-runtime.js';
import {createCvTailoringStore} from '../../infrastructure/applications/sqlite-cv-tailoring-store.js';
import {createCvTailoringService} from '../../application/cv-tailoring.js';
import {documentWorker} from '../../infrastructure/documents/cv-document-adapter.js';
import {createWordCvLocator} from '../../infrastructure/documents/word-cv-locator.js';

const DEFAULT_TEMPLATE_ID = 'standard-cover-letter';
const deployment=deploymentRuntime({env:process.env,projectRoot:fileURLToPath(new URL('../../../',import.meta.url))});
// An unexpected error stops the app with a clear [CRASH] line and a small record; the next start reports it once.
installCrashHandlers({stateDirectory:deployment.state});
{const previous=takePreviousCrash(deployment.state);if(previous)console.warn(`[STARTUP] The previous run stopped unexpectedly at ${previous.at||'an unknown time'} (${previous.kind}: ${previous.name}${previous.code?' '+previous.code:''}${previous.frames?.[0]?' at '+previous.frames[0]:''}). Check the log from that time.`);}

const config = loadRuntimeConfig({
  env: process.env
});

process.stdout.write('[GMAIL_CONFIGURATION] '+JSON.stringify({environment:gmailLoadedEnvironment(process.env)},null,2)+'\n');

const localDiagnosticsEnabled =
  config.features.localDebugLogging === true;

if (localDiagnosticsEnabled) {
  process.stdout.write(
    `[LOCAL_DIAGNOSTICS] startup ` +
    `debugEnabled=true ` +
    `cvInventoryPathProvided=${Boolean(config.storage.cvInventoryPath)} ` +
    `templateDirectoryProvided=${Boolean(config.storage.templateDirectory)}\n`
  );
}
const templateRepository = createFileTemplateRepository({
  templateDirectory: config.storage.templateDirectory
});

const cvLibraryRuntime=resolveCvLibraryRuntime({env:process.env,mode:deployment.mode,projectRoot:fileURLToPath(new URL('../../../',import.meta.url)),server:config.server,legacyInventoryPath:config.storage.cvInventoryPath});
await assertSharedCvReady(cvLibraryRuntime,config.storage.cvFolder);
const cvInventoryRepository = createJsonCvInventoryRepository({
  inventoryPath: cvLibraryRuntime.inventoryPath
});

const companyResearchPort = config.features.enablePerplexityResearch
  ? createPerplexityCompanyResearchAdapter({
      apiKey: config.integrations.perplexity.apiKey
    })
  : null;
// Automatic research runs while a new review page loads, so it gets a shorter limit (half, at most 45 s).
const automaticResearchPort = config.features.enablePerplexityResearch
  ? createPerplexityCompanyResearchAdapter({
      apiKey: config.integrations.perplexity.apiKey,
      timeoutMs: Math.min(45000, Math.round(providerTimeLimitMs() / 2))
    })
  : null;

const coverLetterRefinementPort =
  config.features.enableCoverLetterRefinement
    ? createPerplexityCoverLetterRefinementAdapter({
        apiKey: config.integrations.perplexity.apiKey,
        model: config.integrations.perplexity.refinementModel
      })
    : null;

import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../"
);

const recruiterContactStore = createRecruiterContactStore({
  filePath: deployment.contacts
});

const recruiterContactImportService = createRecruiterContactImportService({
  contactStore: recruiterContactStore
});

const outreachRepository = createOutreachRepository({
  filePath: deployment.outreach
});

// CV ranking reads each CV's indexed full text when the index matches the current file; otherwise its tags.
async function inventoryWithIndexedText() {
  const inventory = await cvInventoryRepository.load();
  if (!cvLibraryInstance) return inventory;
  let texts = {};
  try { texts = (await cvLibraryInstance.indexedTexts()).texts; } catch { texts = {}; }
  return attachIndexedText(inventory, texts);
}
const achievementEvidenceService=createAchievementEvidenceService({inventoryRepository:cvInventoryRepository,rankingInventoryRepository:{load:inventoryWithIndexedText},documentExtractor:createCvDocumentAdapter({cvFolder:process.env.CV_FOLDER})});
const cvEvidenceLoader = createSelectedCvEvidenceLoader({
  inventoryRepository: cvInventoryRepository,
  linkedinRelativePath: String(process.env.CANDIDATE_LINKEDIN_PDF || '').trim(),
  documentExtractor: createCvDocumentAdapter({ cvFolder: process.env.CV_FOLDER })
});

const applicationReviewStore=createSqliteReviewStore({filePath:deployment.reviews});
const jobImportService=createSqliteJobImportStore({filePath:deployment.imports});
let applicationIntelligence=null,applicationIntelligenceStore=null;
if(deployment.mode==='development'){
 try{applicationIntelligenceStore=createApplicationIntelligenceStore({filePath:path.join(deployment.state,'application-intelligence-v1.db')});applicationIntelligence=createApplicationIntelligence({reviews:applicationReviewStore,outreach:outreachRepository,store:applicationIntelligenceStore,inventory:cvInventoryRepository,documentExtractor:createCvDocumentAdapter({cvFolder:config.storage.cvFolder})});}
 catch{applicationIntelligenceStore?.close();applicationIntelligenceStore=null;console.warn('[APPLICATION_INTELLIGENCE] LOCAL_STORE_UNAVAILABLE');}
}

// Workflow automation keeps its own new database; if it cannot open, automation is simply off.
let workflowAutomationStore=null;
try{workflowAutomationStore=createWorkflowAutomationStore({filePath:path.join(deployment.state,'workflow-automation-v1.db')});}catch{console.warn('[WORKFLOW_AUTOMATION] LOCAL_STORE_UNAVAILABLE');}
// Background send queue (new file; used only when the toggle is on).
let sendQueueStore=null;
try{sendQueueStore=createSendQueueStore({filePath:path.join(deployment.state,'send-queue-v1.db')});}catch{console.warn('[SEND_QUEUE] LOCAL_STORE_UNAVAILABLE');}

// Tailored CVs keep their own new database; if it cannot open, the feature is simply off.
// Their PDF copies (made by Word) live in their own state folder; the Gmail workers attach them from TAILORED_CV_FOLDER.
process.env.TAILORED_CV_FOLDER=path.join(deployment.state,'tailored-cv-pdfs');
const candidateDisplayName=process.env.CANDIDATE_DISPLAY_NAME||'Vijay DAFAL';
let cvTailoringStore=null,cvTailoringService=null;
try{cvTailoringStore=createCvTailoringStore({filePath:path.join(deployment.state,'cv-tailoring-v1.db')});cvTailoringService=createCvTailoringService({pdfConverter:createWordPdfConverter(),pdfFiles:createTailoredPdfFiles({folder:process.env.TAILORED_CV_FOLDER}),polisher:createCvPolisher({apiKey:config.integrations.perplexity.apiKey,enabled:config.features.enableCoverLetterRefinement}),reviews:applicationReviewStore,store:cvTailoringStore,worker:payload=>documentWorker(payload),cvFolder:config.storage.cvFolder,locateWord:createWordCvLocator({cvFolder:config.storage.cvFolder}),cvLibrary:async()=>{const data=await cvInventoryRepository.load();return data?.cv_inventory?.cvs||data?.cvs||[];}});}catch{cvTailoringStore?.close();cvTailoringStore=null;console.warn('[CV_TAILORING] LOCAL_STORE_UNAVAILABLE');}

// Application outcomes (insights phase 1) keep their own new database; if it cannot open, recording is simply off.
let insightsStore=null;
try{insightsStore=createApplicationInsightsStore({filePath:path.join(deployment.state,'application-insights-v1.db')});}catch{console.warn('[INSIGHTS] LOCAL_STORE_UNAVAILABLE');}

// Saved portal answers keep their own new database; if it cannot open, the questions helper is simply off.
let answersStore=null;
try{answersStore=createApplicationAnswersStore({filePath:path.join(deployment.state,'application-answers-v1.db')});}catch{console.warn('[QUESTIONS] LOCAL_STORE_UNAVAILABLE');}
// Recruiter replies found in Gmail and the reply drafted for each: a new file, beside the other stores.
let replyThreadsStore=null;
try{replyThreadsStore=createReplyThreadsStore({filePath:path.join(deployment.state,'recruiter-replies-v1.db')});}catch{console.warn('[REPLIES] LOCAL_STORE_UNAVAILABLE');}

// Insights phase 2: the feature snapshot, rebuilt in the background from local data only.
const insightsSnapshot=insightsStore?createInsightsSnapshot({reviews:applicationReviewStore,store:insightsStore,jobImports:jobImportService,
  portalExports:()=>workflowAutomationStore?workflowAutomationStore.portalExports():[],sentEmails:()=>outreachRepository.listSentEmails(),tailoredLatest:id=>cvTailoringStore?cvTailoringStore.latest(id):null,
  scenarioLabel:(scenarioId,assignmentId)=>{try{const a=assignmentId?assignmentEvidenceStore?.get?.(assignmentId):null,s=a?.scenarios?.find(x=>x.id===scenarioId);return s?.title||s?.data?.title||'';}catch{return '';}}}):null;
const evidenceLearning=insightsStore?createEvidenceLearning({store:insightsStore}):null;
insightsSnapshot?.start();

// The CV library (when enabled) supplies indexed CV text for ranking; set once it is installed below.
let cvLibraryInstance=null;

let assignmentEvidenceStore=null;
try{
 const filePath=resolveEvidenceLibraryPath({env:process.env,mode:deployment.mode,state:deployment.state});
 if(filePath)assignmentEvidenceStore=createAssignmentEvidenceStore({filePath});
}catch{console.warn('[ASSIGNMENT_EVIDENCE] LOCAL_STORE_UNAVAILABLE');}

// Save to folder: only an explicit APPLICATION_OUTPUT_FOLDER, never a default. Checked on every save; when unset the page explains how to set it.
const applicationOutputFolder=createApplicationOutputFolder({folder:process.env.APPLICATION_OUTPUT_FOLDER||'',forbidden:[projectRoot,deployment.state,config.storage.cvFolder,'D:\\NewModularProduct-Production']});

// Job Scout keeps its own new database; if it cannot open, the page explains and nothing else changes.
let jobScoutStore=null;
try{jobScoutStore=createSqliteJobScoutStore({filePath:path.join(deployment.state,JOB_SCOUT_DB)});}catch{console.warn('[JOB_SCOUT] LOCAL_STORE_UNAVAILABLE');}
// Apply-online leads keep their own new database; if it cannot open, leads last only until JobApp restarts.
let applyOnlineLeadsStore=null;
try{applyOnlineLeadsStore=createSqliteApplyOnlineLeadsStore({filePath:path.join(deployment.state,APPLY_ONLINE_LEADS_DB)});}catch{console.warn('[APPLY_ONLINE_LEADS] LOCAL_STORE_UNAVAILABLE');}
// Career-portal applications keep their own new database; if it cannot open, the section says so and nothing is saved.
let portalApplicationsStore=null;
try{portalApplicationsStore=createSqlitePortalApplicationsStore({filePath:path.join(deployment.state,PORTAL_APPLICATIONS_DB)});}catch{console.warn('[PORTAL_APPLICATIONS] LOCAL_STORE_UNAVAILABLE');}
let advertRoutesStore=null;
try{advertRoutesStore=createSqliteAdvertRoutesStore({filePath:path.join(deployment.state,ADVERT_ROUTES_DB)});}catch{console.warn('[PORTAL_APPLICATIONS] ADVERT_ROUTES_UNAVAILABLE');}
// Tone decisions (suggested and chosen letter tone) keep their own new database; if it cannot open, polishing is unaffected.
let toneDecisionStore=null;
try{toneDecisionStore=createSqliteToneDecisionStore({filePath:path.join(deployment.state,TONE_DECISIONS_DB)});}catch{console.warn('[TONE_DECISIONS] LOCAL_STORE_UNAVAILABLE');}
const jobScoutOn=featureEnabled('job-scout')&&gmailReplyReadingEnabled();
const jobScoutGmail=String(process.env.GMAIL_FROM_ADDRESS||'').trim();
// More job boards (toggle job-scout-more-boards): each is read only when ticked in Job Scout preferences.
const jobScoutSources=jobScoutOn?[createGmailJobAlertSource({read:args=>readJobAlerts(args),expectedAddress:jobScoutGmail}),
  ...(featureEnabled('job-scout-more-boards')?[createCareerAlertSource({read:args=>readJobAlerts(args),expectedAddress:jobScoutGmail})]:[])]:[];
let jobScoutRoles=[];
const jobScoutReviewer=createJobScoutReviewer({apiKey:config.integrations.perplexity.apiKey,enabled:featureEnabled('job-scout-ai'),roles:()=>jobScoutRoles});
cvInventoryRepository.load().then(inv=>{jobScoutRoles=(inv?.cv_inventory?.cvs||inv?.cvs||[]).map(c=>String(c.role_name||c.role_code||'')).filter(Boolean);}).catch(()=>{});

const server = createLocalServer({
  jobScoutStore,
  applyOnlineLeadsStore,
  portalApplicationsStore,
  advertRoutesStore,
  toneDecisionStore,
  toneTiebreakReader:createToneTiebreakReader({apiKey:config.integrations.perplexity.apiKey,enabled:config.features.enableCoverLetterRefinement&&featureEnabled('tone-advisor-ai')}),
  jobScoutSources,
  jobScoutReviewer,
  jobScoutDailyTime:process.env.JOB_SCOUT_DAILY_TIME,
  jobScoutEnabled:()=>({scout:jobScoutOn,daily:jobScoutOn&&featureEnabled('job-scout-daily')}),
  applicationOutputFolder,
  folderOpener:createExplorerFolderOpener(),
  assignmentEvidenceStore,
  applicationIntelligence,
  coverLetterRefinementMaxWords:config.application.coverLetterRefinementMaxWords,
  jobImportService,
  applicationReviewStore,
  applicationPackExporter:createApplicationPackExporter({cvFolder:config.storage.cvFolder,documents:createTemplateCoverLetterDocuments({stateDirectory:deployment.state}),cvInventory:cvInventoryRepository,candidateName:process.env.CANDIDATE_DISPLAY_NAME||'Vijay DAFAL',wordPathFor:cvTailoringService?(code,pdf)=>cvTailoringService.wordPathForExport(code,pdf):null,tailoredCv:cvTailoringStore?id=>{const l=cvTailoringStore.latest(id);return l?cvTailoringStore.get(id,l.version):null;}:null,recordExport:workflowAutomationStore?(id,link)=>workflowAutomationStore.recordPortalExport(id,link):null}),
  portalExports:workflowAutomationStore?()=>workflowAutomationStore.portalExports():null,
  // Automatic research is on when organisation research is enabled; ENABLE_AUTO_RESEARCH=false turns it off.
  organisationResearchService:workflowAutomationStore?createOrganisationResearchService({store:workflowAutomationStore,research:automaticResearchPort?request=>researchOrganization(request,{companyResearchPort:automaticResearchPort}):null,enabled:String(process.env.ENABLE_AUTO_RESEARCH||'true').toLowerCase()!=='false',dailyCap:Math.max(0,Number.parseInt(process.env.AUTO_RESEARCH_DAILY_CAP||'10',10)||0)}):null,
  cvEvidenceLoader,
  cvTailoringService,
  insightsStore,
  insightsSnapshot,
  evidenceLearning,
  answersStore,
  questionWriter:createQuestionAnswerWriter({apiKey:config.integrations.perplexity.apiKey,enabled:config.features.enableCoverLetterRefinement}),
  // The selected CV's indexed text, for facts it states (certifications, years of experience).
  ownerCertifications:createOwnerCertificationsReader(deployment.state),
  // Keywords: one small AI reading per advert (saved in its own file), with the built-in reader as the fallback.
  advertRequirementsReader:createAdvertRequirementsReader({apiKey:config.integrations.perplexity.apiKey,enabled:config.features.enableCoverLetterRefinement}),
  advertRequirementsStore:createAdvertRequirementsFileStore(deployment.state),
  emailOpenSignalsStore:createEmailOpenSignalsFileStore(deployment.state),
  // Link-click tracking (off unless ENABLE_LINK_TRACKING=true): link ids stay in link-tracking-v1.json on this PC.
  linkClickStore:createLinkClicksFileStore(deployment.state),
  linkTracker:createLinkTracker({store:createLinkTrackingFileStore(deployment.state),log:line=>console.log(line)}),
  cvTextFor:async code=>{try{return cvLibraryInstance?((await cvLibraryInstance.indexedTexts()).texts[code]||''):'';}catch{return '';}},
  replyThreadsStore,
  replyWriter:createRecruiterReplyWriter({apiKey:config.integrations.perplexity.apiKey,enabled:config.features.enableCoverLetterRefinement}),
  // Evidence library: AI drafts of a scenario's answers from a chosen CV (same AI setting; estimate first, one call per click).
  evidenceDraftWriter:createEvidenceDraftWriter({apiKey:config.integrations.perplexity.apiKey,enabled:config.features.enableCoverLetterRefinement}),
  evidenceCvChoices:async()=>{const data=await cvInventoryRepository.load();return (data?.cv_inventory?.cvs||data?.cvs||[]).map(c=>({code:c.role_code,name:c.role_name||c.role_code}));},
  tailoredCvLatest:cvTailoringStore?id=>cvTailoringStore.latest(id):null,
  // Outreach targeting: the ticking limits and your areas are one owner preference.
  sendQueueStore,
  // Daily limit for the background send queue: SEND_QUEUE_DAILY_LIMIT in .env (1-500), otherwise 100.
  sendQueueOptions:{dailyLimit:()=>{const n=Number(process.env.SEND_QUEUE_DAILY_LIMIT);return Number.isInteger(n)&&n>=1&&n<=500?n:100;}},
  targetingPreferences:workflowAutomationStore?{get:key=>workflowAutomationStore.preference(key),set:(key,value)=>workflowAutomationStore.setPreference(key,value)}:null,
  emailThemeDefault:workflowAutomationStore?{get:()=>workflowAutomationStore.preference('emailTheme'),record:id=>workflowAutomationStore.setPreference('emailTheme',id)}:null,
  relationshipMemory:workflowAutomationStore?{get:key=>workflowAutomationStore.relationshipChoice(key),record:(key,name,relationship)=>workflowAutomationStore.recordRelationshipChoice(key,name,relationship)}:null,
  // System check's Re-authorise Gmail button: new sign-in saved to the settings file this process started with, used at once.
  gmailAuthorisation:createGmailAuthorisation({settings:()=>({enabled:String(process.env.ENABLE_GMAIL||'').trim().toLowerCase()==='true',clientId:String(process.env.GMAIL_OAUTH_CLIENT_ID||'').trim(),
    clientSecret:String(process.env.GMAIL_OAUTH_CLIENT_SECRET||'').trim(),fromAddress:String(process.env.GMAIL_FROM_ADDRESS||'').trim(),envFile:startedEnvFile()}),
    callbacks:createLoopbackCallbacks(),google:createGoogleOAuth(),tokenFile:createEnvTokenFile(),pkce:createPkce(),applyToken:token=>{process.env.GMAIL_OAUTH_REFRESH_TOKEN=token;}}),
  // Read-only System check page: data files, CV library and files, documents, services and this PC.
  systemCheck:()=>runSystemCheck(createSystemCheckProbes({stateDirectory:deployment.state,cvFolder:config.storage.cvFolder||'',outputFolder:process.env.APPLICATION_OUTPUT_FOLDER||'',outputForbidden:[projectRoot,deployment.state,config.storage.cvFolder,'D:\\NewModularProduct-Production'],cvTailoringService,
    cvLibrary:async()=>{const data=await cvInventoryRepository.load();return data?.cv_inventory?.cvs||data?.cvs||[];},locateWord:createWordCvLocator({cvFolder:config.storage.cvFolder}),
    probeFiles:(root,relativePaths)=>documentWorker({action:'probe',root,relativePaths}),config,
    schedulerReadiness:()=>schedulerReadiness({inspect:()=>runSchedulerSheet({action:'inspect'},{timeoutMs:20000})})})),
  // Email-domain lookups live in the state folder; the old file inside the source folder is read once if present.
  emailDomainStore:createJsonEmailDomainStore({filePath:path.join(deployment.state,'email-domain-resolutions-v1.json'),legacyPath:fileURLToPath(new URL('../../../data/email-domain-resolutions.json',import.meta.url))}),
  candidateDisplayName,
  cvDocumentAdapter:createCvDocumentAdapter({cvFolder:config.storage.cvFolder}),
  cvInventoryRepository,
  achievementEvidenceService,
  outreachRepository,
  recruiterContactImportService,
  recruiterContactStore,
  researchOrganization: companyResearchPort
    ? (request) => researchOrganization(
        request,
        { companyResearchPort }
      )
    : null,
  coverLetterRefinementPort,
  localDiagnosticsEnabled,
  prepareApplication(request) {
    if (localDiagnosticsEnabled) {
      process.stdout.write(
        `[LOCAL_DIAGNOSTICS] application_prepare_requested ` +
        `jobTitleProvided=${Boolean(request.jobDescriptionOverrides?.role)} ` +
        `jobDescriptionCharacters=${String(request.jobDescriptionText || '').length} ` +
        `jobAdvertProvided=${Boolean(request.jobAdvertLink)} ` +
        `preferredRoleCodeCount=${Array.isArray(request.preferredRoleCodes) ? request.preferredRoleCodes.length : 0} ` +
        `cvHighlightCount=${Array.isArray(request.cvHighlights) ? request.cvHighlights.length : 0}\n`
      );
    }

    return prepareApplicationFromRepositories({
      request: {
        ...request,
        candidateProfile: {
          ...(request.candidateProfile || {}),
          displayName: (
            String(process.env.CANDIDATE_DISPLAY_NAME || '').trim() ||
            String(request.candidateProfile?.displayName || '').trim() ||
            String(request.candidateProfile?.name || '').trim() ||
            String(request.candidateProfile?.firstName || '').trim()
          )
        }
      },
      templateId: DEFAULT_TEMPLATE_ID,
      templateRepository,
      cvInventoryRepository: {load: inventoryWithIndexedText}
    }).then(withoutCvText).then((prepared) => {
      if (localDiagnosticsEnabled) {
        process.stdout.write(
          `[LOCAL_DIAGNOSTICS] application_prepare_completed ` +
          `recommendedRoleCode=${prepared.recommendation?.bestCv?.role_code || 'none'} ` +
          `atsScore=${Number.isFinite(prepared.recommendation?.ats?.score) ? prepared.recommendation.ats.score : 'none'}\n`
        );
      }

      return prepared;
    });
  }
});

// CV_LIBRARY_SHARED_V1_BEGIN
if (cvLibraryRuntime.enabled) {
  cvLibraryInstance = installCvLibrary(server, {
    // Index records also note the Word file and the sections recognised (read-only check).
    describe: async entry => {
      const word = await createWordCvLocator({cvFolder: config.storage.cvFolder})(entry.local_path, cvTailoringStore?.preferences?.(entry.role_code)?.wordFile || '');
      if (!word.relativePath) return {word: {name: '', match: word.match}};
      const result = await documentWorker({action: 'sections', root: config.storage.cvFolder, relativePath: word.relativePath, expectedHash: null});
      return {word: {name: word.name, match: word.match}, sections: describeSections(result.sections)};
    },
    mode: deployment.mode,
    projectRoot,
    sharedDirectory: cvLibraryRuntime.sharedDirectory || '',
    cataloguePath: cvLibraryRuntime.cataloguePath,
    cvFolder: config.storage.cvFolder,
    privateDirectory: cvLibraryRuntime.privateDirectory,
    adapter: createCvDocumentAdapter({cvFolder: config.storage.cvFolder})
  });
  cvLibraryInstance.startAutoIndex();
}
// CV_LIBRARY_SHARED_V1_END

// Logs [SLOW] lines naming what made every tab wait (method, path and milliseconds only).
createSlowStepMonitor().attach(server).start();
server.listen(config.server.port, config.server.host, () => {
  process.stdout.write(
    `Application UI available at http://${config.server.host}:${config.server.port}\n`
  );
});

// The daily Job Scout run: only when its toggle is on (off by default), and only while JobApp is running.
const jobScoutDaily=jobScoutOn&&featureEnabled('job-scout-daily')?createJobScoutDailyTrigger({scout:server.jobScout,log:line=>console.log(line)}):null;
jobScoutDaily?.start();
server.on("close", () => {jobScoutDaily?.stop();jobScoutStore?.close();try{applyOnlineLeadsStore?.close();}catch{}try{portalApplicationsStore?.close();}catch{}try{advertRoutesStore?.close();}catch{}try{toneDecisionStore?.close();}catch{}outreachRepository.close();applicationReviewStore.close();jobImportService.close();applicationIntelligenceStore?.close();assignmentEvidenceStore?.close();});



// Wait for active HTTP requests before closing persistent stores.
for(const signal of ['SIGINT','SIGTERM',...(process.platform==='win32'?['SIGBREAK']:[])])process.on(signal,()=>server.close(()=>process.exit(0)));
