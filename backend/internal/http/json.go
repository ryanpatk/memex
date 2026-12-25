// Package httpapi is memexd's HTTP layer: the router, middleware (request
// id, structured logs, CORS, auth) and the /v1 Repository endpoints. The
// directory is internal/http; the package is httpapi so it never shadows
// net/http.
package httpapi

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// apiError is an error with an HTTP status and a code a client can switch on.
type apiError struct {
	Status  int
	Code    string
	Message string
}

func (e *apiError) Error() string { return e.Code + ": " + e.Message }

func badRequest(msg string) *apiError { return &apiError{http.StatusBadRequest, "bad_request", msg} }
func notFound(msg string) *apiError   { return &apiError{http.StatusNotFound, "not_found", msg} }

var errUnauthorized = &apiError{http.StatusUnauthorized, "unauthorized", "a valid bearer token is required"}

type errorBody struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
	RequestID string `json:"request_id,omitempty"`
}

// writeJSON writes v with status. Responses are never cached: every one is
// a user's own data.
func writeJSON(w http.ResponseWriter, status int, v any) {
	h := w.Header()
	h.Set("Content-Type", "application/json; charset=utf-8")
	h.Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(v)
}

// writeError answers with err's status, or a 500 that says nothing about the
// cause (which is logged with the request id instead).
func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var ae *apiError
	if !errors.As(err, &ae) {
		var pgErr *pgconn.PgError
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			ae = notFound("not found")
		case errors.As(err, &pgErr) && pgErr.Code == "22P02": // invalid_text_representation (a bad uuid)
			ae = badRequest("a parameter has the wrong form")
		case errors.As(err, &pgErr) && (pgErr.Code == "22007" || pgErr.Code == "22008"): // bad datetime
			ae = badRequest("a time parameter has the wrong form")
		default:
			ae = &apiError{http.StatusInternalServerError, "internal", "something went wrong"}
			logger(r).Error("request failed", slog.String("err", err.Error()))
		}
	}
	var body errorBody
	body.Error.Code = ae.Code
	body.Error.Message = ae.Message
	body.RequestID = requestID(r.Context())
	writeJSON(w, ae.Status, body)
}
