//go:build js && wasm

package main

import (
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"math"
	"strconv"
	"syscall/js"
	"time"
)

// One browser worker owns the database. Database operations run synchronously
// there, just as they would in the native engine. Fetch query results one row
// at a time so reading a history sync doesn't duplicate the database in RAM.
type opfsDriver struct{}
type connection struct{}
type statement struct{ query string }
type result struct{ changes, id int64 }
type cursor struct {
	handle  js.Value
	columns []string
}
type transaction struct{}

var storageError = errors.New("local WhatsApp storage unavailable")

func init() { sql.Register("genie-opfs", opfsDriver{}) }

// Never propagate exceptions containing SQL, account data or filenames.
func database(op string, args ...any) (v js.Value, err error) {
	defer func() {
		if recover() != nil {
			err = storageError
		}
	}()
	return js.Global().Get("genieStore").Call(op, args...), nil
}

func (opfsDriver) Open(string) (driver.Conn, error) {
	if _, err := database("open"); err != nil {
		return nil, err
	}
	return connection{}, nil
}

func (connection) Close() error                              { _, err := database("close"); return err }
func (connection) Prepare(query string) (driver.Stmt, error) { return statement{query}, nil }
func (statement) Close() error                               { return nil }
func (statement) NumInput() int                              { return -1 }

func (connection) Begin() (driver.Tx, error) {
	_, err := database("exec", "BEGIN", nil)
	if err != nil {
		return nil, err
	}
	return transaction{}, nil
}
func (tx transaction) Commit() error {
	_, err := database("exec", "COMMIT", nil)
	if err != nil {
		_ = tx.Rollback()
	}
	return err
}
func (transaction) Rollback() error { _, err := database("exec", "ROLLBACK", nil); return err }

func (r result) LastInsertId() (int64, error) { return r.id, nil }
func (r result) RowsAffected() (int64, error) { return r.changes, nil }

func bind(args []driver.Value) []any {
	values := make([]any, len(args))
	for i, a := range args {
		switch v := a.(type) {
		case []byte:
			if v != nil {
				buf := js.Global().Get("Uint8Array").New(len(v))
				js.CopyBytesToJS(buf, v)
				values[i] = buf
			}
		case int64:
			if v > 9007199254740991 || v < -9007199254740991 {
				values[i] = map[string]any{"i64": strconv.FormatInt(v, 10)}
			} else {
				values[i] = v
			}
		case time.Time:
			values[i] = v.Format("2006-01-02 15:04:05.999999999-07:00")
		default:
			values[i] = a
		}
	}
	return values
}

func (s statement) Exec(args []driver.Value) (driver.Result, error) {
	v, err := database("exec", s.query, bind(args))
	if err != nil {
		return nil, err
	}
	id, err := strconv.ParseInt(v.Get("id").String(), 10, 64)
	if err != nil {
		return nil, storageError
	}
	return result{int64(v.Get("changes").Float()), id}, nil
}

func (s statement) Query(args []driver.Value) (driver.Rows, error) {
	v, err := database("query", s.query, bind(args))
	if err != nil {
		return nil, err
	}
	names := v.Get("columns")
	rows := cursor{handle: v.Get("handle"), columns: make([]string, names.Length())}
	for i := range rows.columns {
		rows.columns[i] = names.Index(i).String()
	}
	return &rows, nil
}

func (c *cursor) Columns() []string { return c.columns }
func (c *cursor) Close() error      { _, err := database("finalize", c.handle); return err }
func (c *cursor) Next(dest []driver.Value) error {
	row, err := database("next", c.handle)
	if err != nil {
		return err
	}
	if row.IsNull() {
		return io.EOF
	}
	if row.Length() != len(dest) {
		return storageError
	}
	for i := range dest {
		v := row.Index(i)
		switch v.Type() {
		case js.TypeNull:
			dest[i] = nil
		case js.TypeString:
			dest[i] = v.String()
		case js.TypeNumber:
			n := v.Float()
			if math.Trunc(n) == n && math.Abs(n) < 1<<53 {
				dest[i] = int64(n)
			} else {
				dest[i] = n
			}
		case js.TypeObject:
			if n := v.Get("i64"); n.Type() == js.TypeString {
				value, err := strconv.ParseInt(n.String(), 10, 64)
				if err != nil {
					return storageError
				}
				dest[i] = value
			} else {
				b := make([]byte, v.Length())
				js.CopyBytesToGo(b, v)
				dest[i] = b
			}
		default:
			return storageError
		}
	}
	return nil
}
