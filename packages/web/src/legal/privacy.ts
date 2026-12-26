import type { LegalDocument } from "../legal";
import { OPERATOR } from "./operator";

/** The no-analytics section holds only while the server's CSP allows same-origin scripts alone; widening it makes this document false. */

export const PRIVACY_EN: LegalDocument = {
  doc: "privacy",
  lang: "en",
  effective: "2026-12-26",
  lead: "This notice describes what personal data we collect, the purposes and the bases on which we process it, who else processes it, how long we keep it, and the rights you have. In summary: we run a server that stores your account and what your workspaces contain, including your tasks, chats, documents, files and the record of what your agents did, and whoever runs it can read that content. Your repositories and your sign-ins to agent vendors stay on your own machines.",
  sections: [
    {
      id: "who-is-the-controller",
      heading: "Who is responsible for your data",
      blocks: [
        {
          kind: "para",
          text: `The data controller is ${OPERATOR.legalName}, ${OPERATOR.legalForm}, identification number ${OPERATOR.registrationNumber}.`,
        },
        {
          kind: "contact",
          text: "For anything about your personal data, including any of the requests described below, write to",
          email: OPERATOR.email,
        },
        {
          kind: "para",
          text: "We have not appointed a data protection officer, and are not required to: that obligation is triggered by processing special categories of data about a share of Georgia's population measured in the hundreds of thousands, and we do not set out to collect special categories of data at all. A workspace holds whatever people put into it, so do not put such data there.",
        },
      ],
    },
    {
      id: "what-we-hold",
      heading: "What we hold, why, and on what basis",
      blocks: [
        {
          kind: "para",
          text: "Everything here is stored on the server we operate. First, what belongs to your account:",
        },
        {
          kind: "list",
          items: [
            "Your account name, your email address if the server is configured to send mail, a picture if you upload one, and your Google account's identifier and address if you sign in with Google. Purpose: to have an account and to sign you in and recover it. Basis: performance of the contract with you.",
            "A one-way hash of your password and of your recovery codes, the public half of your passkeys, the secret of your authenticator app in encrypted form, your sessions with the IP address and browser each was opened from, and your API keys if you make any. Purpose: authentication and security. Basis: performance of the contract, and our legitimate interest in the security of your account.",
            "The machines you have connected, their names, the access given to them and single-use enrollment codes. Purpose: to let your own machines work with the server. Basis: performance of the contract.",
            "Email verification, password reset and invitation tokens, and a queue of messages waiting to be sent. Purpose: to send you those messages. Basis: performance of the contract.",
            "Counters of failed sign-in attempts, keyed on the IP address an attempt came from. Purpose: to stop password guessing. Basis: our legitimate interest in the security of your account.",
          ],
        },
        {
          kind: "para",
          text: "Second, what a workspace contains:",
        },
        {
          kind: "list",
          items: [
            "Members and their roles, invitations, projects, tasks, comments, chats, documents and their versions, uploaded files and files agents send.",
            "Agents' names and instructions, skills, tool server settings, automations, and environment variables and arguments set on an agent.",
            "Run records: the prompt, what the agent said, the tools and commands it used and what they returned, the changes it made to files including the text before and after, errors and results. Long values are cut short. A file's contents or a secret an agent prints or reads can therefore end up here.",
            "Usage figures and costs as the agent program reports them, notifications, task history, and messages exchanged with a messenger you linked.",
            "Credentials for what the workspace connects, such as code hosts, apps and messengers.",
          ],
        },
        {
          kind: "para",
          text: "Purpose: to provide the Service to you and to the people you work with. Basis: performance of the contract with you, and our legitimate interest, and that of whoever runs the workspace, in providing it to its other members.",
        },
        {
          kind: "para",
          text: "Whoever runs the server can read what a workspace contains. It is not end-to-end encrypted. We cannot read your password, which we hold only as a hash. Stored credentials, and agents' environment variables and arguments, are encrypted in the database under a key the server holds, so they are not in plain there, but the server uses them and whoever runs it holds that key. Two things are stored as they are: the secret part of a webhook address, and the arguments of a tool server that runs as a command.",
        },
        {
          kind: "para",
          text: "Giving us an account name and a password, or a Google sign-in where the server offers it, is necessary to have an account; without one there is no service to provide. An email address is necessary only where the server sends mail, and without one there is no password recovery.",
        },
        {
          kind: "para",
          text: "We do not make automated decisions about you, we do not profile you, and we do not sell or rent your data to anybody.",
        },
      ],
    },
    {
      id: "what-stays-on-your-machine",
      heading: "What stays on your machine",
      blocks: [
        {
          kind: "para",
          text: "Agents run on people's own machines, not on our server. These stay there:",
        },
        {
          kind: "list",
          items: [
            "Your repositories and worktrees.",
            "Your sign-ins to agent vendors and inference providers.",
            "Your SSH keys, your files and your environment.",
          ],
        },
        {
          kind: "para",
          text: "That ends where something is sent to us: what an agent prints, reads into its answer or changes is part of the run record, a file it sends is stored, and anything a person pastes into a task, chat or document is stored. Environment variables you set on an agent in the page are stored on the server. Values of those variables and of secret arguments that are eight characters or longer are masked out of what a run reports; do not rely on that to hide anything else.",
        },
        {
          kind: "para",
          text: "When you use the page to work with your own machine, including signing an agent in there, that traffic passes through our server, which can read it. The agent programs on your machine send what they work on to their vendors under your own accounts; that does not go through us.",
        },
        {
          kind: "para",
          text: "If you run your own server, none of this reaches us.",
        },
      ],
    },
    {
      id: "who-sees-what",
      heading: "Who in a workspace sees what",
      blocks: [
        {
          kind: "list",
          items: [
            "Members, admins and owners see the workspace's open projects and their tasks, tasks in no project, and shared documents. A private project is seen by the people in its list. An owner can see which private projects exist and who is in them, and can add themselves to one.",
            "Guests see only the projects that list them and those projects' tasks, and may comment. They see the names and email addresses of the members, but not documents, skills, machines or chats.",
            "A private document is for its owner, and for agents working for that person on their own machine. In the product a chat is shown only to the person who has it; messages in a group on a connected messenger are seen by that group.",
            "Whoever owns the machine an agent runs on has that agent's work on their computer, including work and chats other people started with it, and can read it there. Only they see the agent's environment variables and arguments.",
            "For each agent, the details of its tool calls are shown either to everyone who sees the run, or only to the machine's owner and the workspace's owners and admins.",
          ],
        },
        {
          kind: "para",
          text: "Anybody who can see something can copy it. A program you connect to your account, or a key you give one, can read what you can, within the limits you set.",
        },
      ],
    },
    {
      id: "no-analytics",
      heading: "No analytics, and no third-party scripts",
      blocks: [
        {
          kind: "para",
          text: "There is no analytics service, no advertising network, no session recorder and no third-party script of any kind in the application. We do not track you across sites and there is nothing to opt out of.",
        },
        {
          kind: "para",
          text: "This is enforced rather than asserted: the application is served with a Content-Security-Policy that permits scripts only from its own origin, so a third-party tracker could not load even if somebody added one by mistake.",
        },
        {
          kind: "para",
          text: "We use no cookies for tracking. Your sign-in credential is stored by your own browser so that you stay signed in, and it is sent only to the server. Signing in with Google sets one short-lived cookie for that step.",
        },
      ],
    },
    {
      id: "mail",
      heading: "Mail we send you",
      blocks: [
        {
          kind: "para",
          text: "Where the server is configured to send mail, we send transactional messages only: confirm your sign-up, reset your password, verify an address, accept an invitation to an account or a workspace, and tell you of a change to your sign-in security. There is no marketing mail, and there is no list to unsubscribe from.",
        },
        {
          kind: "para",
          text: `Those messages are delivered through ${OPERATOR.mailProvider}, acting as our processor under a written agreement.`,
        },
      ],
    },
    {
      id: "who-else-processes",
      heading: "Who else processes it, and where",
      blocks: [
        {
          kind: "list",
          items: [
            "Hetzner Online GmbH, in Germany and Finland, hosts the server, its databases and uploaded files, as our processor under a data processing agreement.",
            `${OPERATOR.mailProvider}, for outbound mail, as our processor under a written agreement.`,
          ],
        },
        {
          kind: "para",
          text: "Those are our processors. We add none without updating this page.",
        },
        {
          kind: "para",
          text: "Where a processor is outside Georgia, the transfer is made on a basis the Law on Personal Data Protection permits: to a country recognised as providing adequate protection, or otherwise under the standard contractual clauses the regulator accepts, together with any permission it requires. We will tell you which applies if you ask.",
        },
        {
          kind: "para",
          text: "A workspace can also connect other services. Nothing goes to any of them unless somebody in the workspace, or for sign-in the person signing in, turns it on, and that service then handles what it receives under its own terms:",
        },
        {
          kind: "list",
          items: [
            "A messenger (Telegram, Slack, Lark, DingTalk or WeCom): the agent's replies, short notes of what it is doing, and notices about tasks go to it, and messages and files sent to the bot come to us.",
            "A code host (GitHub, GitLab, Gitea or Forgejo): we ask it about the connected repositories and pull requests using the credential given, and it sends us events.",
            "An app or a remote tool server (MCP): the calls an agent makes to it, with whatever the agent puts in them, pass through our server to it.",
            "Importing a skill from an address: our server fetches it from there. Looking at a plugin from GitHub before installing it: your browser fetches its description from GitHub.",
            "Google sign-in, where the server offers it and you choose it: Google learns that you are signing in, and tells us your account identifier and email address.",
            "Webhooks: these come in. What a sender posts to an automation's address is stored.",
          ],
        },
      ],
    },
    {
      id: "how-long",
      heading: "How long we keep it",
      blocks: [
        {
          kind: "list",
          items: [
            "A sign-up that is never confirmed lapses after 24 hours and is removed within three days.",
            "An address verification link lasts 24 hours, a password reset link 1 hour and an account invitation link 48 hours; used or expired tokens are removed within about two days after they expire. A workspace invitation can be accepted for 7 days.",
            "The record of a delivered or abandoned message is removed after about 7 days; its text is cleared once it is delivered or abandoned.",
            "A session ends after 180 days without use. Revoked sessions are removed after about 7 days, enrollment codes about 7 days after they are used or expire.",
            "Failed sign-in counters are held in memory and do not survive a restart.",
            "The feed of recent changes keeps 7 days. The log of calls to connected apps, the log of what outside programs did and the bodies of received webhooks are kept about 30 days. Messenger queue entries that were handled or sent are removed after about 30 days; the messages themselves stay in the chat or task.",
            "An uploaded file that was never attached to anything is removed after about a day. The record of starting an agent on a task goes 7 days after it ends, and the output of its setup commands within about an hour and a quarter.",
            "Everything else in a workspace, including tasks, comments, chats, documents, files and run records, has no time limit: it is kept until somebody with the right to delete it does, or the workspace is deleted.",
          ],
        },
        {
          kind: "para",
          text: "The server is backed up before it is updated, and backups are not removed automatically. Something deleted from the server remains in an older backup until that backup is deleted.",
        },
      ],
    },
    {
      id: "deleting",
      heading: "Deleting a workspace, leaving one, and deleting your account",
      blocks: [
        {
          kind: "para",
          text: "An owner can delete a workspace. That deletes its projects, tasks, comments, chats, documents, files, run records, agents and connections for everybody in it.",
        },
        {
          kind: "para",
          text: "When you leave a workspace or are removed from it, your membership goes, tasks assigned to you are unassigned, agents you made or that run on your machines are archived, runs you started or that use them are cancelled, your private documents and folders are deleted, and your app accounts and messenger links there are removed. What you wrote stays: comments, tasks, shared documents and run records. Your chats also stay stored, although nobody else is shown them in the product.",
        },
        {
          kind: "para",
          text: "You can delete your account in your account settings, once somebody else owns any workspace you solely own that has other people in it. Your sign-in data, keys, picture and linked Google account are deleted and your machines are disconnected. Workspaces where you are the only member are deleted with everything in them. In the others you leave as above, your name is shown as Deleted account and your email address is removed from the people list and pending invitations. What you wrote stays, including anything in it that names you, and invitations already answered keep the address they were sent to. If you want particular content removed, delete it first or ask us.",
        },
      ],
    },
    {
      id: "your-rights",
      heading: "What you can ask us to do",
      blocks: [
        {
          kind: "para",
          text: "You may ask us to tell you what data we hold about you and how we process it, to correct it, to update it, to delete it, to block it, or to give you a copy in a portable form. You may object to processing we do on the basis of our legitimate interest, and where we ever rely on your consent you may withdraw it at any time.",
        },
        {
          kind: "para",
          text: "We answer within 10 working days, and within 3 working days where you have asked us to block data. If we need longer the law allows a limited extension, and we will tell you why before the deadline rather than after it.",
        },
        {
          kind: "para",
          text: "Asking us to delete your account means deleting it; we cannot keep it and forget it at the same time. What deleting it leaves behind is described above. Where a workspace is run by somebody else, such as your employer, we may refer a request about its content to them.",
        },
      ],
    },
    {
      id: "security",
      heading: "How it is protected, and what happens if that fails",
      blocks: [
        {
          kind: "para",
          text: "Passwords are stored only as one-way hashes. Traffic is encrypted in transit. Access to the server's databases is limited to the operator. The software keeps no general access log of who read what. It does record some actions: your sign-ins, the history of a task, changes to an agent's protected settings, calls to connected apps and what outside programs did. There is a published process for reporting security vulnerabilities in the SECURITY.md file of our source repository, and we would rather hear about a problem than not.",
        },
        {
          kind: "para",
          text: "If personal data is breached in a way that is likely to cause you harm, we notify the supervisory authority within 72 hours and tell you without undue delay.",
        },
      ],
    },
    {
      id: "complaints",
      heading: "If you are not satisfied",
      blocks: [
        {
          kind: "contact",
          text: "Tell us first — it is usually faster. Write to",
          email: OPERATOR.email,
        },
        {
          kind: "para",
          text: "You also have the right to complain to the supervisory authority. In Georgia that is the State Audit Office of Georgia, which took over personal data protection supervision from the Personal Data Protection Service. If you live in the European Union or the United Kingdom you may instead complain to your own national supervisory authority, and you may go to court wherever the law lets you.",
        },
      ],
    },
    {
      id: "changes",
      heading: "Changes to this page",
      blocks: [
        {
          kind: "para",
          text: "If we change what we collect, why, who processes it or how long we keep it, we change this page and move the date at the top. Where a change needs telling rather than publishing, we email the address on your account.",
        },
      ],
    },
  ],
  credits: [
    {
      work: "Basecamp open-source policies",
      author: "37signals",
      licence: "CC BY 4.0",
      workUrl: "https://github.com/basecamp/policies",
      licenceUrl: "https://creativecommons.org/licenses/by/4.0/",
    },
  ],
};
