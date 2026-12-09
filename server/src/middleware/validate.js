/** validate(schema, 'body'|'query'|'params') -> replaces req[source] with the parsed (trimmed, typed) value. */
export const validate = (schema, source = 'body') => {
  const middleware = (req, res, next) => {
    const r = schema.safeParse(req[source]);
    if (!r.success) return next(r.error);
    req[source] = r.data;
    next();
  };
  middleware.validates = source; // lets the route inventory test see what each route checks
  return middleware;
};
