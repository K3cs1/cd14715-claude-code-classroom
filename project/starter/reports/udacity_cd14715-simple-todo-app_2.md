# 🔍 Code Review Report

## Summary

| Metric | Value |
|--------|-------|
| **Overall Score** | 0/100 |
| **Files Reviewed** | 1 |
| **Critical Issues** | 3 |
| **High Priority Tests** | 9 |
| **Refactoring Opportunities** | 7 |

## 🎯 Top Recommendations

1. 🚨 **security**: Fix SQL injection in searchTodos (line 121): `keyword` is interpolated into a LIKE query. Use a parameterized query (`LIKE $1 OR description LIKE $1`, with `%${keyword}%` as the bound value) and escape LIKE metacharacters.
   - Files: src/todo.ts

2. 🚨 **security**: Fix SQL injection in searchTodosByStatus (line 132): the `completed` string is concatenated unquoted into the WHERE clause. Change the parameter to a boolean and bind it with `completed = $1`. Convert any query-string value with an explicit 'true'/'false' check at the call site.
   - Files: src/todo.ts

3. 🚨 **security**: Fix SQL injection in getTodosByUser (line 143): `userId` is embedded in a quoted SQL literal. Bind it as `ut.user_id = $1`.
   - Files: src/todo.ts

4. 🚨 **test-coverage**: Add tests for searchTodos, searchTodosByStatus and getTodosByUser. Mock `./database` and assert that injection payloads (`'; DROP TABLE todos; --`, `true OR 1=1`, `' OR '1'='1`) never appear in the SQL text and are passed as bound parameters. The current suite never mocks `db`, so it cannot detect these flaws.
   - Files: src/todo.test.ts, src/todo.ts

5. ⚠️ **security**: getTodosByUser (line 141) accepts any `userId` with no authorization check, so it exposes other users' todos (IDOR). Derive the user ID from the authenticated session or verify ownership in the caller.
   - Files: src/todo.ts

## 📁 File Details

### 📄 `src/todo.ts`

**Quality Score:** 0/100 | **Coverage:** ~33%

#### Issues (9)
  - Line 121: `critical` `searchTodos` interpolates the user-supplied `keyword` straight into the SQL string. Input such as `%' OR '1'='1` returns every row. Input such as `'; DROP TABLE todos; --` or a UNION SELECT can modify or delete data, or read other tables, if the driver allows stacked queries. A search endpoint is usually reachable by any user, so this is directly exploitable.
  - Line 132: `critical` `searchTodosByStatus` concatenates the `completed` string into the WHERE clause with no quotes, validation or parameter binding. An attacker can send `true OR 1=1` or `0; DELETE FROM todos`. Because the value is unquoted, there is not even a string literal to break out of. Typing the parameter as `string` when the column is boolean also invites this misuse.
  - Line 143: `critical` `getTodosByUser` embeds `userId` in a quoted SQL literal. A value such as `x' OR '1'='1` returns every user's todos, and UNION payloads can read other tables. This is also an access-control bypass, because it exposes other users' data.

  *...and 6 more*

#### Test Gaps (13)
  - `searchTodos (line 120)` (critical priority)
  - `searchTodosByStatus (line 130)` (critical priority)

  *...and 11 more*

#### Refactoring Opportunities (7)
  - **extract-function**: Every read function repeats the same steps: run db.query, then cast the rows with `as Todo[]`. Extract a small private helper, `queryTodos(sql, params?)`, that owns the query call and the cast. The three new search functions and getAllTodos then shrink to a query string plus parameters. Existing and new functions can share it. It also gives a single place to later replace the unchecked cast with a row-to-Todo mapper, for example created_at to createdAt.
  - **pattern-improvement**: Replace string interpolation with a parameterized query, matching the convention already used in createTodo, getTodoById, updateTodoStatus and deleteTodo. Build the `%keyword%` pattern in TypeScript and pass it as a single parameter. `$1` can be referenced twice, so one value serves both LIKE clauses. For any normal keyword the matching rows are identical. Keywords containing quotes are now treated as literal text, as intended. This is a structural refactor to the file's own established pattern, not a feature change.

  *...and 5 more*

---

*Generated at 2026-12-08T12:41:49.364Z • Duration: 144083ms*
