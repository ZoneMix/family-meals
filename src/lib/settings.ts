import { readBots } from "./auth";
import { readHousehold } from "./household";
import { readZone } from "./week";

/** The settings the app cannot use as they are, for whoever runs it. The app logs these when it starts. */
export const settingProblems = (): string[] => [readHousehold(), readZone(), readBots()].flatMap(({ problems }) => problems);
