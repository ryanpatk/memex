# memexd: a static binary on a distroless base. Build from backend/:
#   docker build -t memexd backend
FROM golang:1.25-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/memexd ./cmd/memexd

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/memexd /memexd
USER nonroot:nonroot
EXPOSE 8080
ENTRYPOINT ["/memexd"]
