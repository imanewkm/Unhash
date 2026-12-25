type Env = Record<string, string | undefined>;

export function testDatabaseUrl(env?: Env): string;
export function prepareTestDatabase(env?: Env): Promise<string>;
