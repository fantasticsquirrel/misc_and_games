/** Minimal database contract shared by PostgreSQL and the single-owner Android store. */
export interface DatabaseResult<Row = Record<string, unknown>> {
  readonly rows: Row[];
  readonly rowCount: number | null;
}
export interface DatabaseQuery {
  query<Row = any>(sql: string, values?: any[]): Promise<DatabaseResult<Row>>;
}
export interface DatabaseClient extends DatabaseQuery {
  release(error?: Error | boolean): void;
}
export interface DatabasePool extends DatabaseQuery {
  connect(): Promise<DatabaseClient>;
  end(): Promise<void>;
}
