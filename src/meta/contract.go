// SPDX-License-Identifier: AGPL-3.0-or-later
package main

import (
	"context"
	"errors"
)

type Client interface {
	List(ctx context.Context) ([]Chat, error)
	Thread(ctx context.Context, jid string, before int64) ([]Message, error)
	Send(ctx context.Context, jid, text string) (string, error)
	Close()
}
type Chat struct {
	JID          string `json:"jid"`
	Name         string `json:"name"`
	Address      string `json:"address"`
	Text         string `json:"text"`
	At           int64  `json:"at"`
	Unread       int64  `json:"unread"`
	Mine         bool   `json:"mine"`
	Group        bool   `json:"group"`
	CanSend      bool   `json:"canSend"`
	AlertAllowed bool   `json:"alertAllowed"`
}
type Message struct {
	ID     string `json:"id"`
	Text   string `json:"text"`
	Sender string `json:"sender,omitempty"`
	At     int64  `json:"at"`
	Mine   bool   `json:"mine"`
}

var (
	ErrAuth        = errors.New("auth")
	ErrChallenge   = errors.New("challenge")
	ErrOffline     = errors.New("connection")
	ErrUnsupported = errors.New("unsupported")
	ErrUncertain   = errors.New("uncertain")
	ErrInvalid     = errors.New("invalid")
)
