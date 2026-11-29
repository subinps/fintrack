-- Tag filters compile to `"tags" @> ARRAY[$1]`, which a b-tree index cannot serve,
-- so every tag search was a sequential scan over the user's whole history.
CREATE INDEX IF NOT EXISTS "Transaction_tags_gin_idx"
ON "Transaction" USING GIN ("tags");
