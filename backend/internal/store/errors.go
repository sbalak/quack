package store

type Error struct {
	Status int
	Msg    string
	Code   string
}

func (e *Error) Error() string { return e.Msg }

func bad(msg string) error { return &Error{Status: 400, Msg: msg} }

func forbidden(msg string) error { return &Error{Status: 403, Msg: msg} }

func missing() error { return &Error{Status: 404, Msg: "Not found."} }

func notFound(msg string) error { return &Error{Status: 404, Msg: msg} }

func conflict(msg string) error { return &Error{Status: 409, Msg: msg} }
