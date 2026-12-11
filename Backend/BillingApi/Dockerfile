# Hearth POS API – container image for Render (or any Docker host).
# Build context: Backend/BillingApi  (set Render "Root Directory" to Backend/BillingApi)

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY BillingApi.csproj ./
RUN dotnet restore BillingApi.csproj
COPY . ./
RUN dotnet publish BillingApi.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=build /app ./
ENV ASPNETCORE_ENVIRONMENT=Production \
    DOTNET_RUNNING_IN_CONTAINER=true
# Render tells the app which port to use through $PORT; fall back to 8080 elsewhere.
EXPOSE 8080
CMD ["sh", "-c", "ASPNETCORE_URLS=http://0.0.0.0:${PORT:-8080} exec dotnet BillingApi.dll"]
