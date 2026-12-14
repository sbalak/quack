FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /out/quack ./cmd/quack

FROM alpine:3.20
RUN apk add --no-cache ca-certificates
COPY --from=build /out/quack /quack
EXPOSE 8080
ENTRYPOINT ["/quack"]
