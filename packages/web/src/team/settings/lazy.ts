import { chunk } from "../chunk";

export const ProfilePage = chunk(() => import("../account/AccountPage").then((module) => module.ProfilePage));
export const AccessPage = chunk(() => import("../account/AccountPage").then((module) => module.AccessPage));
export const NewKeyPage = chunk(() => import("../account/AccountPage").then((module) => module.NewKeyPage));
export const PeoplePage = chunk(() => import("../account/ServerPage").then((module) => module.PeoplePage));
export const ServerSettingsPage = chunk(() => import("../account/ServerPage").then((module) => module.ServerSettingsPage));

export const SETTINGS_PAGES = [ProfilePage, AccessPage, NewKeyPage, PeoplePage, ServerSettingsPage];
