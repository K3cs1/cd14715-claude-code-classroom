# 🔍 Code Review Report

## Summary

| Metric | Value |
|--------|-------|
| **Overall Score** | 4/100 |
| **Files Reviewed** | 1 |
| **Critical Issues** | 3 |
| **High Priority Tests** | 4 |
| **Refactoring Opportunities** | 4 |

## 🎯 Top Recommendations

1. 🚨 **security**: Fix SQL injection in searchTodos (line 121): `keyword` is interpolated into the LIKE clause. Use a parameterized query (`LIKE $1` with `%keyword%` as a bound value), escape LIKE wildcards, and reject empty keywords.
   - Files: src/todo.ts

2. 🚨 **security**: Fix SQL injection in searchTodosByStatus (line 132): `completed` is a string concatenated into the WHERE clause with no quoting. Change the parameter to boolean and bind it as `$1`. Parse strings once at the API boundary.
   - Files: src/todo.ts

3. 🚨 **security**: Fix SQL injection in getTodosByUser (line 142): `userId` is interpolated into a quoted literal in the JOIN query. Use `WHERE ut.user_id = $1` with a bound parameter.
   - Files: src/todo.ts

4. 🚨 **test-coverage**: Add injection-focused tests for searchTodos, searchTodosByStatus and getTodosByUser. Spy on db.query and assert that malicious input never appears in the SQL text and is passed as a bound parameter. No tests exist for any of the three new functions.
   - Files: src/todo.test.ts, src/todo.ts

5. ⚠️ **test-coverage**: Add happy-path, empty-result and db-error-propagation tests for the three new query functions. The existing test file does not mock `./database`.
   - Files: src/todo.test.ts, src/todo.ts

## 📁 File Details

### 📄 `src/todo.ts`

**Quality Score:** 9/100 | **Coverage:** ~0%

#### Issues (8)
  - Line 121: `critical` `searchTodos` interpolates the user-supplied `keyword` directly into the SQL string. Input such as `' OR 1=1; DROP TABLE todos; --` or `%' UNION SELECT ... --` lets an attacker read, modify or delete any data the DB account can reach. The rest of the file uses parameterized queries, so this function breaks the established pattern. LIKE wildcards (`%`, `_`) in the keyword are also not escaped, so users can craft expensive patterns.
  - Line 132: `critical` `searchTodosByStatus` concatenates a raw string into the SQL with no quotes and no validation. The value `completed` is typed `string`, so a payload like `true; DELETE FROM todos` or `false OR 1=1` is executed as SQL. This is the most easily exploitable of the three because no quote escaping is needed.
  - Line 142: `critical` `getTodosByUser` embeds `userId` in a single-quoted string literal. A value like `x' OR '1'='1` returns every user's todos, and stacked or UNION payloads allow wider data exfiltration or modification.

  *...and 5 more*

#### Test Gaps (6)
  - `searchTodos (line 120)` (critical priority)
  - `searchTodosByStatus (line 132)` (critical priority)

  *...and 4 more*

#### Refactoring Opportunities (4)
  - **extract-function**: Every read function repeats the same two steps: run the query, then cast the rows with `rows as Todo[]`. Extract a private `queryTodos(query, params?)` helper that owns the cast. The cast then lives in one place, and a later change such as mapping `created_at` to `createdAt` only needs one edit. `getTodoById` can use the same helper.
  - **pattern-improvement**: The new functions build SQL by string interpolation and concatenation, while the rest of the module (createTodo, getTodoById, updateTodoStatus, deleteTodo) uses `$n` placeholders. Align them with the existing convention. Build the `%keyword%` wildcard in JavaScript and pass it as a parameter. Move the SQL into named constants so it reads like the other queries. Results for benign input are unchanged. Input that was previously interpreted as SQL is now treated as data, which is intended. Delete the stale 'VULNERABILITY' and 'VULNERABLE' comments once this is done.

  *...and 2 more*

---

*Generated at 2026-12-04T12:04:56.118Z • Duration: 114797ms*
